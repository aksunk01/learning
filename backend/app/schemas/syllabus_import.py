from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.assignment import AssignmentCreate
from app.schemas.course import CourseCreate
from app.schemas.grading_category import GradingCategoryCreate
from app.schemas.grading_extraction import ExtractedGradingCategory


# Draft schemas are deliberately loose (no meeting/time validators): the user
# fixes whatever the extraction got wrong in the review form, and strict
# validation runs at confirm time via SyllabusImportPayload.
class ExtractedMeeting(BaseModel):
    is_online: bool = False
    days: list[str] = Field(default_factory=list)
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = None


class ExtractedCourseInfo(BaseModel):
    name: str | None = None
    code: str | None = None
    description: str | None = None
    timezone: str | None = None
    meetings: list[ExtractedMeeting] = Field(default_factory=list)


class AssignmentDraft(BaseModel):
    title: str
    description: str | None = None
    assignment_type: str | None = None
    due_at: datetime | None = None
    points: float | None = None
    weight_percent: float | None = None
    raw_due_text: str | None = None


class SyllabusDraftResponse(BaseModel):
    course: ExtractedCourseInfo
    grading_categories: list[ExtractedGradingCategory]
    assignments: list[AssignmentDraft]


class SyllabusImportPayload(BaseModel):
    course: CourseCreate
    grading_categories: list[GradingCategoryCreate] = Field(default_factory=list)
    assignments: list[AssignmentCreate] = Field(default_factory=list)
