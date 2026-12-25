from google import genai
from google.genai import types

from app.core.config import settings
from app.schemas.course_extraction import CourseExtractionResult
from app.services.gemini_retry import generate_with_fallback

EXTRACTION_MODEL = "gemini-3.6-flash"
FALLBACK_MODEL = "gemini-2.5-flash"


class CourseMetadataExtractionService:

    def __init__(self) -> None:
        self.client = genai.Client(
            api_key=settings.GOOGLE_API_KEY
        )

    def extract_course_metadata(self, text: str) -> CourseExtractionResult:
        prompt = f"""
Extract the course name, course code, a short description, and the recurring
class meeting schedule from the syllabus below.

Syllabus text:
{text}
"""

        def generate(model: str):
            return self.client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                    response_schema=CourseExtractionResult,
                    system_instruction=(
                        "You extract course identity and meeting-schedule information "
                        "from a course syllabus. "

                        "name: the full course title. "

                        "code: the course code (e.g. \"CS 101\"). "

                        "description: a 1-2 sentence summary of what the course covers, "
                        "taken from or closely paraphrasing the syllabus - do not invent "
                        "content not supported by the text. "

                        "timezone: an IANA timezone name (e.g. \"America/New_York\") only "
                        "if the syllabus states or clearly implies one; otherwise omit it. "

                        "meetings: each recurring class meeting pattern, with its days of "
                        "the week (lowercase full names: monday, tuesday, ...), start_time "
                        "and end_time in 24-hour HH:MM format, and location. Mark a meeting "
                        "is_online true and leave days/start_time/end_time empty if it has "
                        "no fixed in-person time. "

                        "Leave a field null or empty if the syllabus does not state it - do "
                        "not guess or invent values."
                    )
                )
            )

        response = generate_with_fallback(generate, EXTRACTION_MODEL, FALLBACK_MODEL)

        if not response.text:
            raise ValueError("Gemini returned an empty extraction response")

        return CourseExtractionResult.model_validate_json(response.text)
