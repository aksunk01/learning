import { baseUrlOrThrow, handleResponse } from "@/lib/api-helpers";

export async function fetchCourses(token) {
  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });

  return handleResponse(response, 'Failed to fetch courses');
}

export async function fetchCourse(courseId, token) {
  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses/${courseId}`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });

  return handleResponse(response, 'Failed to fetch course');
}

export async function deleteCourse(courseId, token) {
  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses/${courseId}`, {
    method: 'DELETE',
    headers: { 'Authorization': `Bearer ${token}` },
  });

  return handleResponse(response, 'Failed to delete course');
}

export async function updateCourse(courseId, courseData, token) {
  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses/${courseId}`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(courseData),
  });

  return handleResponse(response, 'Failed to update course');
}

export async function createCourse(courseData, token) {
  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(courseData),
  });

  return handleResponse(response, 'Failed to create course');
}

// Upload a syllabus and get back a draft { course, grading_categories, assignments }.
// Nothing is saved on the backend.
export async function extractSyllabus(file, token) {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses/syllabus/extract`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: formData,
  });

  return handleResponse(response, 'Failed to read syllabus');
}

// Create the course, its syllabus material, grading categories and assignments
// from the reviewed draft in one request.
export async function createCourseFromSyllabus(file, payload, token) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('payload', JSON.stringify(payload));

  const response = await fetch(`${baseUrlOrThrow()}/api/v1/courses/from-syllabus`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: formData,
  });

  return handleResponse(response, 'Failed to create course');
}
