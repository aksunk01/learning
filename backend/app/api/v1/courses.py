import os
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.db.dependencies import get_db
from app.models.assignment import Assignment
from app.models.course import Course
from app.models.course_material import CourseMaterial
from app.models.grading_category import GradingCategory
from app.models.semester import Semester
from app.models.user import User
from app.schemas.course import CourseCreate, CourseResponse, CourseUpdate
from app.schemas.syllabus_import import AssignmentDraft, SyllabusDraftResponse, SyllabusImportPayload
from app.api.auth import get_current_user
from app.services.assignment_extraction import AssignmentExtractionService
from app.services.assignment_processing import normalize_due_at
from app.services.course_info_extraction import CourseInfoExtractionService
from app.services.document_processing.material_service import CourseMaterialProcessingService
from app.services.document_processing.service import DocumentProcessingError, DocumentProcessingService
from app.services.grading_extraction import GradingCategoryExtractionService
from app.services.storage import delete_file, upload_file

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


SYLLABUS_EXTENSIONS = {".pdf", ".docx"}
MAX_SYLLABUS_FILE_SIZE_BYTES = 25 * 1024 * 1024


def read_syllabus_upload(file: UploadFile) -> tuple[str, bytes]:
    extension = Path(file.filename or "").suffix.lower()

    if extension not in SYLLABUS_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{extension or 'unknown'}'. Upload a PDF or DOCX syllabus.",
        )

    file_data = file.file.read(MAX_SYLLABUS_FILE_SIZE_BYTES + 1)

    if len(file_data) > MAX_SYLLABUS_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds the {MAX_SYLLABUS_FILE_SIZE_BYTES // (1024 * 1024)}MB size limit",
        )

    return extension, file_data


@router.post("/syllabus/extract", response_model=SyllabusDraftResponse)
def extract_syllabus(file: UploadFile = File(...), current_user: User = Depends(get_current_user)):
    "Read a syllabus and return a draft course, grading breakdown and assignments. Nothing is saved."

    extension, file_data = read_syllabus_upload(file)

    with tempfile.NamedTemporaryFile(delete=False, suffix=extension) as temp_file:
        temp_file.write(file_data)
        temp_path = temp_file.name

    try:
        chunks = DocumentProcessingService().process(temp_path)
    except DocumentProcessingError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    finally:
        os.remove(temp_path)

    text = "\n\n---\n\n".join(chunk.content for chunk in chunks)

    try:
        # The three Gemini calls are independent, so run them side by side.
        with ThreadPoolExecutor(max_workers=3) as executor:
            course_future = executor.submit(CourseInfoExtractionService().extract_course_info, text)
            grading_future = executor.submit(GradingCategoryExtractionService().extract_categories, text)
            assignments_future = executor.submit(AssignmentExtractionService().extract_assignments, text)

            course_info = course_future.result()
            grading = grading_future.result()
            extracted_assignments = assignments_future.result()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to extract syllabus information: {e}",
        )

    assignments = []

    for extracted in extracted_assignments.assignments:
        try:
            due_at = normalize_due_at(extracted.due_date, extracted.due_time)
        except ValueError:
            # Malformed date from the model: leave it for the user to fill in.
            due_at = None

        assignments.append(
            AssignmentDraft(
                title=extracted.title,
                description=extracted.description,
                assignment_type=extracted.assignment_type,
                due_at=due_at,
                points=extracted.points,
                weight_percent=extracted.weight_percent,
                raw_due_text=extracted.raw_due_text,
            )
        )

    return SyllabusDraftResponse(
        course=course_info,
        grading_categories=grading.categories,
        assignments=assignments,
    )


@router.post("/from-syllabus", response_model=CourseResponse, status_code=status.HTTP_201_CREATED)
def create_course_from_syllabus(
    file: UploadFile = File(...),
    payload: str = Form(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    "Create a course, its syllabus material, grading categories and assignments from a reviewed draft"

    try:
        data = SyllabusImportPayload.model_validate_json(payload)
    except ValidationError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=e.errors(include_url=False, include_context=False),
        )

    _, file_data = read_syllabus_upload(file)

    course_data = data.course
    validate_semester_ownership(course_data.semester_id, db, current_user.id)
    validate_color_unique_in_semester(course_data.semester_id, course_data.color, db, current_user.id)

    course = Course(
        name=course_data.name,
        code=course_data.code,
        description=course_data.description,
        semester_id=course_data.semester_id,
        schedule=course_data.schedule.model_dump() if course_data.schedule else None,
        color=course_data.color,
        user_id=current_user.id,
    )
    db.add(course)
    db.flush()

    material_id = uuid4()
    object_name = f"courses/{course.id}/materials/{material_id}/{file.filename}"

    try:
        upload_file(object_name=object_name, file_data=file_data, content_type=file.content_type)
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to upload file {e}",
        )

    try:
        material = CourseMaterial(
            id=material_id,
            course_id=course.id,
            name=file.filename,
            material_type="syllabus",
            file_name=file.filename,
            file_path=object_name,
            mime_type=file.content_type,
            file_size=len(file_data),
        )
        db.add(material)

        db.add_all(
            GradingCategory(
                course_id=course.id,
                material_id=material_id,
                name=category.name,
                weight_percent=category.weight_percent,
            )
            for category in data.grading_categories
        )

        db.add_all(
            Assignment(
                course_id=course.id,
                material_id=material_id,
                # category_id is dropped: it could point at a category the user doesn't own.
                **assignment.model_dump(exclude_unset=True, exclude={"category_id"}),
            )
            for assignment in data.assignments
        )

        db.commit()
    except Exception:
        db.rollback()

        try:
            delete_file(object_name)
        except Exception:
            pass

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create course from syllabus",
        )

    # Chunk + embed for RAG only; the reviewed assignments/grading must not be re-extracted.
    # A failure here leaves the course in place with the material marked "failed".
    try:
        CourseMaterialProcessingService().process(
            material=material,
            db=db,
            extract_structured_data=False,
        )
    except Exception:
        pass

    db.refresh(course)
    return course
