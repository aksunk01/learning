from google import genai
from google.genai import types

from app.core.config import settings
from app.schemas.grading_extraction import GradingExtractionResult
from app.services.gemini_retry import generate_with_fallback

EXTRACTION_MODEL = "gemini-3.6-flash"
FALLBACK_MODEL = "gemini-2.5-flash"


class GradingCategoryExtractionService:

    def __init__(self) -> None:
        self.client = genai.Client(
            api_key=settings.GOOGLE_API_KEY
        )

    def extract_categories(self, text: str, course_context: str | None = None) -> GradingExtractionResult:
        prompt = f"""
Extract the grading breakdown (weighted categories) from the course syllabus below.

Course context:
{course_context or "Not provided"}

Course material:
{text}
"""

        def generate(model: str):
            return self.client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                    response_schema=GradingExtractionResult,
                    system_instruction=(

                        "You extract the grading breakdown from a course syllabus - the named "
                        "categories of graded work and the percentage weight each category "
                        "contributes to the final grade. Examples of categories: Homework, "
                        "Quizzes, Midterm Exam, Final Exam, Participation, Labs, Projects. "

                        "Only extract a category when the syllabus explicitly states a weight "
                        "percentage for it. "

                        "Do not invent, guess, or estimate a weight percentage that is not "
                        "explicitly stated in the provided text. "

                        "Do not extract individual assignments, due dates, or point totals - "
                        "only the named grading categories and their weight percentages. "

                        "Preserve the category name as closely as practical to the source "
                        "material. "

                        "If the syllabus contains no explicit grading breakdown with stated "
                        "weight percentages, return an empty categories list."
                    )
                )
            )

        response = generate_with_fallback(generate, EXTRACTION_MODEL, FALLBACK_MODEL)

        if not response.text:
            raise ValueError("Gemini returned an empty extraction response")

        result = GradingExtractionResult.model_validate_json(
            response.text
        )

        result.categories = [
            category
            for category in result.categories
            if category.weight_percent is not None
        ]

        return result
