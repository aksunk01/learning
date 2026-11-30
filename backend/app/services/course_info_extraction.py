import time

from google.genai import errors, types

from app.schemas.syllabus_import import ExtractedCourseInfo
from app.services.gemini_client_pool import GeminiClientPool

EXTRACTION_MODEL = "gemini-3.6-flash"
_MAX_ATTEMPTS = 3

SYSTEM_INSTRUCTION = (
    "You extract basic course information from a course syllabus: the course name, "
    "the course code (for example CS 101 or MATH-2210), a short description, and the "
    "regular class meeting schedule. "

    "Do not invent or guess any value that is not explicitly stated in the provided text. "
    "If a field is not specified, return null for it (or an empty meetings list). "

    "For each regular weekly meeting pattern, return the lowercase full weekday names "
    "(monday, tuesday, ...), start_time and end_time as 24-hour HH:MM local wall-clock "
    "times exactly as the syllabus states them (do not convert to UTC), and the location. "
    "Meetings with different times or locations (for example a lecture and a lab) are "
    "separate entries. If the course is explicitly online/asynchronous with no meeting "
    "time, return a single meeting with is_online true and no days or times. "

    "Only set timezone (an IANA name such as America/New_York) when the syllabus states it. "
    "Keep the description to one or two sentences taken from the syllabus's own course description."
)


class CourseInfoExtractionService:

    def __init__(self) -> None:
        self.pool = GeminiClientPool()

    def extract_course_info(self, text: str) -> ExtractedCourseInfo:
        prompt = f"""
Extract the course information from the syllabus below.

Syllabus:
{text}
"""

        def call(client):
            return client.models.generate_content(
                model=EXTRACTION_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                    response_schema=ExtractedCourseInfo,
                    system_instruction=SYSTEM_INSTRUCTION,
                ),
            )

        response = None

        for attempt in range(1, _MAX_ATTEMPTS + 1):
            try:
                response = self.pool.run(call)
                break
            except errors.APIError as e:
                if e.code not in (429, 503):
                    raise

                if attempt == _MAX_ATTEMPTS:
                    raise

                time.sleep(2 ** (attempt - 1))

        if not response.text:
            raise ValueError("Gemini returned an empty course info response")

        return ExtractedCourseInfo.model_validate_json(response.text)
