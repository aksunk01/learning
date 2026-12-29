from uuid import UUID
from datetime import datetime, timezone, time, date
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, selectinload
from sqlalchemy import func

from app.api.auth import get_current_user
from app.db.dependencies import get_db
from app.models.assignment import Assignment
from app.models.assignment_material import AssignmentMaterial
from app.models.assignment_subtask import AssignmentSubtask
from app.models.course import Course
from app.models.course_material import CourseMaterial
from app.models.task_time_log import TaskTimeLog
from app.models.user import User
from app.schemas.assignment import (
    AssignmentResponse,
    AssignmentCreate,
    AssignmentCompletionUpdate,
    AssignmentDetailResponse,
    AssignmentMaterialResponse,
    AssignmentMaterialsLinkRequest,
    AssignmentMaterialUpdate,
    AssignmentUpdate
)
from app.schemas.assignment_subtask import (
    AcceptSubtasksRequest,
    AssignmentSubtaskCreate,
    AssignmentSubtaskResponse,
    AssignmentSubtaskUpdate,
    SubtaskCompletionUpdate,
)
from app.schemas.planner_ai import SubtaskSuggestionResult
from app.services.planner_ai import PlannerAIService



EASTERN_TIME = ZoneInfo("America/New_York")


def current_wall_clock_time() -> datetime:
    """Current time as a naive Eastern wall-clock datetime, matching how due_at is stored."""
    return datetime.now(EASTERN_TIME).replace(tzinfo=None)


router = APIRouter(
    prefix="/courses/{course_id}/assignments",
    tags=["Assignments"]
)

all_assignments_router = APIRouter(
    prefix="/assignments",
    tags=["Assignments"]
)

def query_upcoming_assignments(db: Session, user_id: UUID, limit: int | None = None, semester_id: UUID | None = None) -> list[Assignment]:
    now = current_wall_clock_time()

    query = (
        db.query(Assignment)
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Course.user_id == user_id,
            Assignment.due_at >= now,
            Assignment.is_completed == False
        )
        .order_by(
            Assignment.due_at.asc()
        )
    )

    if semester_id is not None:
        query = query.filter(Course.semester_id == semester_id)

    if limit is not None:
        query = query.limit(limit)

    return query.all()

def query_overdue_assignments(db: Session, user_id: UUID, semester_id: UUID | None = None)-> list[Assignment]:
    now = current_wall_clock_time()

    query = (
        db.query(Assignment)
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Course.user_id ==user_id,
            Assignment.due_at < now,
            Assignment.is_completed == False
        )
        .order_by(
            Assignment.due_at.desc()
        )
    )

    if semester_id is not None:
        query = query.filter(Course.semester_id == semester_id)

    return query.all()

def query_assignments_in_range(db: Session, user_id: UUID, start_at: datetime | None = None, end_at: datetime | None = None, course_id: UUID | None = None, semester_id: UUID | None = None, include_completed: bool = False) -> list[Assignment]:
    query = (
        db.query(Assignment)
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Course.user_id == user_id
        )
    )

    if not include_completed:
        query = query.filter(Assignment.is_completed == False)

    if course_id is not None:
        query = query.filter(
            Assignment.course_id == course_id
        )

    if semester_id is not None:
        query = query.filter(
            Course.semester_id == semester_id
        )

    if start_at is not None:
        query = query.filter(
            Assignment.due_at >= start_at
        )

    if end_at is not None:
        query = query.filter(
            Assignment.due_at <= end_at
        )

    return(
        query
        .order_by(
            Assignment.due_at.asc().nullslast()
        )
        .all()

    )

def query_upcoming_assignment_count(db: Session, user_id: UUID, semester_id: UUID | None = None) -> int:
    now = current_wall_clock_time()

    query = (
        db.query(func.count(Assignment.id))
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Course.user_id == user_id,
            Assignment.due_at >= now,
            Assignment.is_completed == False
        )
    )

    if semester_id is not None:
        query = query.filter(Course.semester_id == semester_id)

    return query.scalar()

def query_upcoming_counts_by_course(db: Session, user_id: UUID, semester_id: UUID | None = None):
    now = current_wall_clock_time()

    query = (
        db.query(
            Course.id.label("course_id"),
            Course.name.label("course_name"),
            Course.code.label("course_code"),
            func.count(Assignment.id).label("count")
        )
        .join(
            Assignment,
            Assignment.course_id == Course.id
        )
        .filter(
            Course.user_id == user_id,
            Assignment.due_at >= now,
            Assignment.is_completed == False
        )
    )

    if semester_id is not None:
        query = query.filter(Course.semester_id == semester_id)

    return(
        query
        .group_by(
            Course.id,
            Course.name,
            Course.code
        )
        .order_by(
            Course.name.asc()
        )
        .all()
    )

@router.get("", response_model=list[AssignmentResponse])
def get_course_assignments(course_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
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

    assignments = (
        db.query(Assignment)
        .filter(
            Assignment.course_id == course_id
        )
        .order_by(
            Assignment.due_at.asc().nullslast()
        )
        .all()
    )

    return assignments


@router.post("", response_model=AssignmentResponse, status_code=status.HTTP_201_CREATED)
def create_assignment(
    course_id: UUID,
    assignment_data: AssignmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # Verify course exists and belongs to current user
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

    # Create the assignment
    assignment = Assignment(
        course_id=course_id,
        **assignment_data.model_dump(exclude_unset=True)
    )
    
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    
    return assignment



@all_assignments_router.get("", response_model=list[AssignmentResponse])
def get_all_assignments(course_id: UUID | None = None, start: date | None = None, end: date | None = None, semester_id: UUID | None = None, include_completed: bool = False, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    start_at = None
    end_at = None

    if start is not None:
        start_at = datetime.combine(start, time.min)

    if end is not None:
        end_at = datetime.combine(end, time.max)

    return query_assignments_in_range(
        db = db,
        user_id=current_user.id,
        start_at=start_at,
        end_at=end_at,
        course_id=course_id,
        semester_id=semester_id,
        include_completed=include_completed
    )


@all_assignments_router.get("/upcoming", response_model=list[AssignmentResponse])
def get_upcoming_assignments(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return query_upcoming_assignments(
        db = db,
        user_id=current_user.id
    )

@all_assignments_router.get("/overdue", response_model=list[AssignmentResponse])
def get_overdue_assignment(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return query_overdue_assignments(
        db=db,
        user_id=current_user.id
    )


def query_completed_assignments(db: Session, user_id: UUID, limit: int = 20, semester_id: UUID | None = None) -> list[Assignment]:
    """Query completed assignments for a user, ordered by completion date descending."""
    query = (
        db.query(Assignment)
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Course.user_id == user_id,
            Assignment.is_completed == True
        )
        .order_by(
            Assignment.completed_at.desc().nullslast()
        )
    )

    if semester_id is not None:
        query = query.filter(Course.semester_id == semester_id)

    return query.limit(limit).all()

@all_assignments_router.delete("/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_assignment(assignment_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):

    assignment = (
        db.query(Assignment)
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    db.delete(assignment)
    db.commit()

    return None


@all_assignments_router.patch("/{assignment_id}/completion", response_model=AssignmentResponse)
def update_assignment_completion(
    assignment_id: UUID,
    completion_data: AssignmentCompletionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    assignment = (
        db.query(Assignment)
        .join(
            Course,
            Assignment.course_id == Course.id
        )
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    assignment.is_completed = completion_data.is_completed

    if completion_data.is_completed:
        assignment.completed_at = datetime.now(timezone.utc)

        if completion_data.actual_minutes is not None:
            db.add(TaskTimeLog(
                user_id=current_user.id,
                assignment_id=assignment.id,
                subtask_id=None,
                course_id=assignment.course_id,
                assignment_type=assignment.assignment_type,
                estimated_minutes=assignment.estimated_minutes,
                actual_minutes=completion_data.actual_minutes,
            ))
    else:
        assignment.completed_at = None

    db.commit()
    db.refresh(assignment)

    return assignment


# New endpoint for assignment detail
@all_assignments_router.get("/{assignment_id}", response_model=AssignmentDetailResponse)
def get_assignment_detail(
    assignment_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    "Get an assignment detail by ID including linked materials"

    # Get the assignment with joined course and materials
    assignment = (
        db.query(Assignment)
        .join(Course)
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .options(
            selectinload(Assignment.assignment_materials)
            .selectinload(AssignmentMaterial.material)
        )
        .first()
    )

    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    # Return the assignment with linked materials
    return assignment


# New endpoint for linking course materials to an assignment
@all_assignments_router.post("/{assignment_id}/materials", response_model=list[AssignmentMaterialResponse])
def link_assignment_materials(
    assignment_id: UUID,
    link_request: AssignmentMaterialsLinkRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    "Link existing course materials to an assignment"

    # Get the assignment with joined course to verify ownership
    assignment = (
        db.query(Assignment)
        .join(Course)
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    # Verify all requested materials belong to the same course as the assignment
    course_id = assignment.course_id
    
    # Check for duplicate material IDs within the request itself
    material_ids = [link.material_id for link in link_request.materials]
    if len(material_ids) != len(set(material_ids)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Duplicate material IDs found in request"
        )
    
    # Check if any material is already linked to this assignment
    existing_links = (
        db.query(AssignmentMaterial)
        .filter(
            AssignmentMaterial.assignment_id == assignment_id,
            AssignmentMaterial.material_id.in_(material_ids)
        )   
        .all()
    )
    
    if existing_links:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Some materials are already linked to this assignment"
        )
    
    # Check that all materials belong to the same course as the assignment
    materials = (
        db.query(CourseMaterial)
        .filter(
            CourseMaterial.id.in_(material_ids),
            CourseMaterial.course_id == course_id
        )
        .all()
    )
    
    if len(materials) != len(material_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="One or more materials do not belong to the assignment's course"
        )
    
    # Check if more than one material has is_primary=true
    primary_materials = [link for link in link_request.materials if link.is_primary]
    if len(primary_materials) > 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only one material can be marked as primary"
        )
    
    # If there's a new primary material, unset any existing primary link for this assignment
    if primary_materials:
        db.query(AssignmentMaterial)\
          .filter(AssignmentMaterial.assignment_id == assignment_id)\
          .update({"is_primary": False})
    
    # Create the new assignment-material links
    new_links = []
    for material_link in link_request.materials:
        link = AssignmentMaterial(
            assignment_id=assignment_id,
            material_id=material_link.material_id,
            relationship_type=material_link.relationship_type,
            is_primary=material_link.is_primary
        )
        db.add(link)
        new_links.append(link)
    
    db.commit()
    
    # Reload the created links with material data for proper response serialization
    if new_links:
        reloaded_links = (
            db.query(AssignmentMaterial)
            .options(selectinload(AssignmentMaterial.material))
            .filter(AssignmentMaterial.id.in_([link.id for link in new_links]))
            .all()
        )
        return reloaded_links
    
    # Return the created links
    return new_links


# New endpoint for updating an assignment-material link
@all_assignments_router.patch("/{assignment_id}/materials/{material_id}", response_model=AssignmentMaterialResponse)
def update_assignment_material(
    assignment_id: UUID,
    material_id: UUID,
    update_data: AssignmentMaterialUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    "Update an existing assignment-material link"

    # Get the assignment with joined course to verify ownership
    assignment = (
        db.query(Assignment)
        .join(Course)
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    # Find the specific link to update
    link = (
        db.query(AssignmentMaterial)
        .filter(
            AssignmentMaterial.assignment_id == assignment_id,
            AssignmentMaterial.material_id == material_id
        )
        .first()
    )

    if not link:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment-material link not found"
        )

    # Update the link with provided data
    if update_data.relationship_type is not None:
        link.relationship_type = update_data.relationship_type
    
    if update_data.is_primary is not None:
        # If setting as primary, unset any other primary links for this assignment
        if update_data.is_primary:
            db.query(AssignmentMaterial)\
              .filter(AssignmentMaterial.assignment_id == assignment_id)\
              .update({"is_primary": False})

            db.flush()
        
        link.is_primary = update_data.is_primary

    db.commit()
    db.refresh(link)
    
    # Reload the link with material data for proper response serialization
    reloaded_link = (
        db.query(AssignmentMaterial)
        .options(selectinload(AssignmentMaterial.material))
        .filter(AssignmentMaterial.id == link.id)
        .first()
    )
    
    return reloaded_link


@all_assignments_router.delete("/{assignment_id}/materials/{material_id}", status_code=status.HTTP_204_NO_CONTENT)
def unlink_assignment_material(assignment_id: UUID, material_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    "Unlink an existing assignment-material relationship"

    assignment = (
        db.query(Assignment)
        .join(Course)
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    link = (
        db.query(AssignmentMaterial)
        .filter(
            AssignmentMaterial.assignment_id == assignment_id,
            AssignmentMaterial.material_id == material_id
        )
        .first()
    )

    if not link:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment-material link not found"
        )

    db.delete(link)
    db.commit()

    return None

@router.patch("/{assignment_id}", response_model=AssignmentResponse)
def update_assignment(assignment_id: UUID, assignment_update: AssignmentUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    "Update an existing assignment's details"

    assignment = (
        db.query(Assignment)
        .join(Course)
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == current_user.id
        )
        .first()
    )

    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    update_data = assignment_update.model_dump(exclude_unset=True)

    for field, value in update_data.items():
        setattr(assignment, field, value)

    db.commit()
    db.refresh(assignment)

    return assignment


def _get_owned_assignment(db: Session, assignment_id: UUID, user_id: UUID) -> Assignment:
    assignment = (
        db.query(Assignment)
        .join(Course)
        .filter(
            Assignment.id == assignment_id,
            Course.user_id == user_id
        )
        .first()
    )

    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found"
        )

    return assignment


def _get_owned_subtask(db: Session, assignment_id: UUID, subtask_id: UUID, user_id: UUID) -> AssignmentSubtask:
    _get_owned_assignment(db, assignment_id, user_id)

    subtask = (
        db.query(AssignmentSubtask)
        .filter(
            AssignmentSubtask.id == subtask_id,
            AssignmentSubtask.assignment_id == assignment_id
        )
        .first()
    )

    if not subtask:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subtask not found"
        )

    return subtask


@all_assignments_router.get("/{assignment_id}/subtasks", response_model=list[AssignmentSubtaskResponse])
def list_subtasks(assignment_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_owned_assignment(db, assignment_id, current_user.id)

    return (
        db.query(AssignmentSubtask)
        .filter(AssignmentSubtask.assignment_id == assignment_id)
        .order_by(AssignmentSubtask.order_index.asc())
        .all()
    )


@all_assignments_router.post("/{assignment_id}/subtasks", response_model=AssignmentSubtaskResponse, status_code=status.HTTP_201_CREATED)
def create_subtask(assignment_id: UUID, subtask_data: AssignmentSubtaskCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_owned_assignment(db, assignment_id, current_user.id)

    max_order = (
        db.query(func.max(AssignmentSubtask.order_index))
        .filter(AssignmentSubtask.assignment_id == assignment_id)
        .scalar()
    )

    subtask = AssignmentSubtask(
        assignment_id=assignment_id,
        title=subtask_data.title,
        estimated_minutes=subtask_data.estimated_minutes,
        scheduled_date=subtask_data.scheduled_date,
        order_index=(max_order + 1) if max_order is not None else 0,
        source="manual",
    )

    db.add(subtask)
    db.commit()
    db.refresh(subtask)

    return subtask


@all_assignments_router.post("/{assignment_id}/subtasks/generate", response_model=SubtaskSuggestionResult)
def generate_subtasks(assignment_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    "Ask the AI to propose a subtask breakdown. Suggestions are NOT persisted - the client reviews/edits them and calls /subtasks/accept to save."
    assignment = _get_owned_assignment(db, assignment_id, current_user.id)

    service = PlannerAIService()

    return service.suggest_subtasks(
        title=assignment.title,
        description=assignment.description,
        assignment_type=assignment.assignment_type,
        points=assignment.points,
        weight_percent=assignment.weight_percent,
        due_at_text=assignment.due_at.isoformat() if assignment.due_at else None,
        course_name=assignment.course.name,
    )


@all_assignments_router.post("/{assignment_id}/subtasks/accept", response_model=list[AssignmentSubtaskResponse])
def accept_subtasks(assignment_id: UUID, request: AcceptSubtasksRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    "Persist a reviewed (possibly edited) list of AI-suggested subtasks."
    _get_owned_assignment(db, assignment_id, current_user.id)

    max_order = (
        db.query(func.max(AssignmentSubtask.order_index))
        .filter(AssignmentSubtask.assignment_id == assignment_id)
        .scalar()
    )
    next_order = (max_order + 1) if max_order is not None else 0

    created = []

    for offset, subtask_data in enumerate(request.subtasks):
        subtask = AssignmentSubtask(
            assignment_id=assignment_id,
            title=subtask_data.title,
            estimated_minutes=subtask_data.estimated_minutes,
            scheduled_date=subtask_data.scheduled_date,
            order_index=next_order + offset,
            source="ai",
        )
        db.add(subtask)
        created.append(subtask)

    db.commit()

    for subtask in created:
        db.refresh(subtask)

    return created


@all_assignments_router.patch("/{assignment_id}/subtasks/{subtask_id}", response_model=AssignmentSubtaskResponse)
def update_subtask(assignment_id: UUID, subtask_id: UUID, update: AssignmentSubtaskUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    subtask = _get_owned_subtask(db, assignment_id, subtask_id, current_user.id)

    for field, value in update.model_dump(exclude_unset=True).items():
        setattr(subtask, field, value)

    db.commit()
    db.refresh(subtask)

    return subtask


@all_assignments_router.delete("/{assignment_id}/subtasks/{subtask_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_subtask(assignment_id: UUID, subtask_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    subtask = _get_owned_subtask(db, assignment_id, subtask_id, current_user.id)

    db.delete(subtask)
    db.commit()

    return None


@all_assignments_router.patch("/{assignment_id}/subtasks/{subtask_id}/completion", response_model=AssignmentSubtaskResponse)
def update_subtask_completion(assignment_id: UUID, subtask_id: UUID, completion_data: SubtaskCompletionUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    subtask = _get_owned_subtask(db, assignment_id, subtask_id, current_user.id)
    assignment = subtask.assignment

    subtask.is_completed = completion_data.is_completed

    if completion_data.is_completed:
        subtask.completed_at = datetime.now(timezone.utc)

        if completion_data.actual_minutes is not None:
            db.add(TaskTimeLog(
                user_id=current_user.id,
                assignment_id=assignment.id,
                subtask_id=subtask.id,
                course_id=assignment.course_id,
                assignment_type=assignment.assignment_type,
                estimated_minutes=subtask.estimated_minutes,
                actual_minutes=completion_data.actual_minutes,
            ))
    else:
        subtask.completed_at = None

    db.commit()
    db.refresh(subtask)

    return subtask