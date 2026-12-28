import uuid

from sqlalchemy import String, ForeignKey, Text
from sqlalchemy.orm import relationship, mapped_column, Mapped
from sqlalchemy.dialects.postgresql import UUID, JSONB

from app.db.base import Base

class Course(Base):
    __tablename__ = "courses"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        index=True,
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    name: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    code: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
    )

    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    semester_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("semesters.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    schedule: Mapped[dict | None] = mapped_column(
        JSONB,
        nullable=True,
    )

    color: Mapped[str] = mapped_column(
        String(7),
        nullable=False,
        server_default="#3b82f6",
    )

    archived: Mapped[bool] = mapped_column(
        nullable=False,
        server_default="false",
    )

    user = relationship(
        "User",
        back_populates="courses",
    )

    semester = relationship(
        "Semester",
        back_populates="courses",
    )

    materials = relationship(
        "CourseMaterial",
        back_populates="course",
        cascade="all, delete-orphan"
    )

    assignments = relationship(
        "Assignment",
        back_populates="course",
        cascade="all, delete-orphan"
    )

    grading_categories = relationship(
        "GradingCategory",
        back_populates="course",
        cascade="all, delete-orphan"
    )

    conversations = relationship(
        "Conversation",
        back_populates="course",
    )
