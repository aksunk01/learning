from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.dependencies import get_db
from app.models.course import Course
from app.models.course_material import CourseMaterial
from app.models.document_chunk import DocumentChunk
from app.models.semester import Semester
from app.models.user import User
from app.schemas.course import CourseCreate, CourseResponse, CourseUpdate
from app.schemas.course_extraction import CourseExtractionResult
from app.api.auth import get_current_user
from app.services.course_extraction import CourseMetadataExtractionService
from app.services.storage import delete_file

router = APIRouter(
    prefix='/courses',
    tags=['Courses']
)


def get_owned_course(course_id: UUID, db: Session, current_user: User) -> Course:
    course = (
        db.query(Course)
        .filter(
            Course.id == course_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found"
        )

    return course

def validate_semester_ownership(semester_id: UUID | None, db: Session, user_id: UUID) -> None:
    if semester_id is None:
        return

    semester = db.query(Semester).filter(Semester.id == semester_id, Semester.user_id == user_id).first()

    if semester is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Semester not found")

def validate_color_unique_in_semester(
    semester_id: UUID | None,
    color: str,
    db: Session,
    user_id: UUID,
    exclude_course_id: UUID | None = None,
) -> None:
    if semester_id is None:
        return

    query = db.query(Course).filter(
        Course.user_id == user_id,
        Course.semester_id == semester_id,
        Course.color == color,
    )

    if exclude_course_id is not None:
        query = query.filter(Course.id != exclude_course_id)

    if query.first() is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Another class in this semester already uses this color",
        )

@router.post(
    "",
    response_model=CourseResponse,
    status_code=status.HTTP_201_CREATED
)

def create_course(course_data: CourseCreate, db:Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    validate_semester_ownership(course_data.semester_id, db, current_user.id)
    validate_color_unique_in_semester(course_data.semester_id, course_data.color, db, current_user.id)

    course = Course(
        name=course_data.name,
        code=course_data.code,
        description=course_data.description,
        semester_id=course_data.semester_id,
        schedule=course_data.schedule.model_dump() if course_data.schedule else None,
        color=course_data.color,
        user_id=current_user.id
         )

    db.add(course)
    db.commit()
    db.refresh(course)

    return course

@router.get(
    "",
    response_model=list[CourseResponse]
)
def get_courses(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    courses = (db.query(Course).filter(Course.user_id == current_user.id).all())
    return courses


@router.get("/{course_id}", response_model=CourseResponse)
def get_course(course_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    course = db.query(Course).filter(Course.id == course_id, Course.user_id == current_user.id).first()
    
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    return course

@router.put("/{course_id}", response_model=CourseResponse)
def update_course(course_id: UUID, course_data: CourseUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    course = db.query(Course).filter(Course.id == course_id, Course.user_id == current_user.id).first()
    
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    update_data = course_data.model_dump(
        exclude_unset=True
    )

    if "semester_id" in update_data:
        validate_semester_ownership(update_data["semester_id"], db, current_user.id)

    if "semester_id" in update_data or "color" in update_data:
        validate_color_unique_in_semester(
            update_data.get("semester_id", course.semester_id),
            update_data.get("color", course.color),
            db,
            current_user.id,
            exclude_course_id=course.id,
        )

    for field, value in update_data.items():
        setattr(course, field, value)
    
    db.commit()
    db.refresh(course)

    return course


@router.delete("/{course_id}", status_code=status.HTTP_200_OK)
def delete_course(course_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    course = db.query(Course).filter(Course.id == course_id, Course.user_id == current_user.id).first()
    
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    try:
        for material in course.materials:
            delete_file(material.file_path)
        
        db.delete(course)
        db.commit()
    except Exception as e:
        db.rollback()

        raise HTTPException(
            status_code = status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete course: {e}"
        )

    return{
        "message": "Course and all associated materials deleted successfully"
    }


@router.post("/{course_id}/metadata/detect", response_model=CourseExtractionResult)
def detect_course_metadata(course_id: UUID, material_id: UUID | None = None, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    "Extract course name/code/description/schedule from a processed syllabus material, for the user to review before applying"

    get_owned_course(course_id, db, current_user)

    if material_id is not None:
        material = (
            db.query(CourseMaterial)
            .filter(
                CourseMaterial.id == material_id,
                CourseMaterial.course_id == course_id
            )
            .first()
        )

        if not material:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course material not found")
    else:
        material = (
            db.query(CourseMaterial)
            .filter(
                CourseMaterial.course_id == course_id,
                CourseMaterial.material_type.ilike("syllabus")
            )
            .order_by(CourseMaterial.created_at.desc())
            .first()
        )

        if not material:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No material tagged \"syllabus\" was found for this course. Upload one, or pass material_id explicitly."
            )

    if material.processing_status != "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This material hasn't finished processing yet, so there is no extracted text to scan."
        )

    chunks = (
        db.query(DocumentChunk)
        .filter(DocumentChunk.material_id == material.id)
        .order_by(DocumentChunk.chunk_index)
        .all()
    )

    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This material has no processed text to scan."
        )

    combined_text = "\n\n---\n\n".join(chunk.content for chunk in chunks)

    return CourseMetadataExtractionService().extract_course_metadata(combined_text)
