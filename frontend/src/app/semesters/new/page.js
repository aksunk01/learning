"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSemester } from "@/lib/semesters-api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export default function NewSemesterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Semester name is required");
      return;
    }

    const token = localStorage.getItem("access_token");
    if (!token) {
      router.push("/login");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      const semester = await createSemester(
        {
          name: trimmedName,
          start_date: startDate || null,
          end_date: endDate || null,
        },
        token
      );

      router.push(`/semesters/${semester.id}/courses`);
    } catch (err) {
      setError(err.message || "Failed to create semester");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Create a new semester</CardTitle>
          <CardDescription>
            Start here, then you&apos;ll add courses to it one at a time -
            each one can autofill from a syllabus.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <FieldGroup>
              <Field name="name">
                <FieldLabel>Name</FieldLabel>
                <Input
                  placeholder="e.g. Fall 2026"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
              </Field>

              <div className="flex gap-2">
                <Field name="start_date" className="flex-1">
                  <FieldLabel>Start date</FieldLabel>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </Field>

                <Field name="end_date" className="flex-1">
                  <FieldLabel>End date</FieldLabel>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </Field>
              </div>
            </FieldGroup>

            {error && <FieldError>{error}</FieldError>}

            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? "Creating..." : "Create semester & add courses"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
