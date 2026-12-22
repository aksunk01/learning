from pydantic import BaseModel, Field


class ExtractedCourseMeeting(BaseModel):
    is_online: bool = False
    days: list[str] = Field(default_factory=list)
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = None


class CourseExtractionResult(BaseModel):
    name: str | None = None
    code: str | None = None
    description: str | None = None
    timezone: str | None = None
    meetings: list[ExtractedCourseMeeting] = Field(default_factory=list)
