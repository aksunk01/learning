"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { login, register } from "@/lib/auth-api";
import { useRouter } from "next/navigation";
import { CalendarIcon, LockIcon, ArrowRightIcon } from "lucide-react";
import { BrandMark } from "@/components/navigation/app-dock";

const PREVIEW_DAYS = [
  {
    label: "WED 21",
    items: [
      { time: "09:05", title: "Computer Systems" },
      { time: "23:59", title: "Problem Set 7" },
    ],
  },
  {
    label: "THU 22",
    items: [{ time: "15:00", title: "Study group" }],
  },
  {
    label: "FRI 23",
    items: [
      { time: "13:25", title: "Linear Algebra" },
      { time: "23:59", title: "Web server project" },
    ],
  },
];

export default function Home() {
  const [mode, setMode] = useState("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  useEffect(() => {
    if (localStorage.getItem("access_token")) {
      router.replace("/dashboard");
    }
  }, [router]);

  const signIn = async (targetEmail, targetPassword) => {
    const response = await login(targetEmail, targetPassword);

    if (!response.access_token) {
      throw new Error("Login failed: Invalid response from server");
    }

    localStorage.setItem("access_token", response.access_token);
    router.push("/dashboard");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      if (mode === "create-account") {
        await register(email, password);
      }

      await signIn(email, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleModeChange = (value) => {
    setMode(value);
    setError("");
  };

  return (
    <div className="flex min-h-screen w-full">
      <div className="hidden w-[46%] flex-col justify-between bg-[#183d2e] p-12 text-[#f2faf0] lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center rounded-[9px] bg-[#b7f0a9] p-2 text-[#183d2e]">
            <BrandMark className="size-[23px]" />
          </div>
          <span className="text-xl font-bold">Dueboard</span>
        </div>

        <div className="flex flex-col gap-4">
          <p className="font-mono text-xs text-[#b7f0a9]">THE SEMESTER PLANNER</p>
          <h1 className="text-5xl font-bold leading-tight tracking-tight lg:text-6xl">
            Make room
            <br />
            for what&apos;s next.
          </h1>
          <p className="text-lg text-[#bcd8c6]">
            See what&apos;s due, plan around class, and know where
            <br />
            you stand before finals.
          </p>

          <div className="mt-2 flex flex-col gap-3 rounded-[15px] border border-[#4c6a5d] bg-[#2c4e3f] p-[19px]">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-[#bcd8c6]">AT A GLANCE</span>
              <span className="text-[#b7f0a9]">THIS WEEK</span>
            </div>
            <div className="flex items-start gap-2">
              {PREVIEW_DAYS.map((day) => (
                <div key={day.label} className="flex flex-1 flex-col gap-2 rounded-lg bg-[#325445] p-2">
                  <p className="font-mono text-[11px] text-[#bcd8c6]">{day.label}</p>
                  {day.items.map((item) => (
                    <div key={item.title} className="flex flex-col gap-1 rounded-md bg-[#3d5d58] p-1.5 text-[#dfd1ff]">
                      <p className="font-mono text-[10px]">{item.time}</p>
                      <p className="text-xs font-bold">{item.title}</p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[13px] font-medium text-[#bcd8c6]">
          <CalendarIcon className="size-[15px]" />
          Classes, assignments, and grades in one place.
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-center bg-background px-8 py-9 sm:px-16">
        <div className="mx-auto flex w-full max-w-[440px] flex-col gap-[17px]">
          <p className="font-mono text-[11px] text-muted-foreground uppercase">
            {mode === "create-account" ? "Get started" : "Welcome back"}
          </p>
          <h1 className="text-[39px] leading-[44px] font-bold tracking-tight text-foreground">
            {mode === "create-account" ? "Create your account" : "Sign in to Dueboard"}
          </h1>
          <p className="text-[15px] text-muted-foreground">
            {mode === "create-account" ? "Set up your workspace in a minute." : "Pick up where you left off."}
          </p>

          <div className="flex w-fit items-center gap-1 rounded-[9px] bg-muted p-1">
            <button
              type="button"
              onClick={() => handleModeChange("sign-in")}
              className={`rounded-md px-3 py-1.5 text-xs ${
                mode === "sign-in" ? "border border-border bg-background font-bold text-foreground" : "font-medium text-muted-foreground"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("create-account")}
              className={`rounded-md px-3 py-1.5 text-xs ${
                mode === "create-account" ? "border border-border bg-background font-bold text-foreground" : "font-medium text-muted-foreground"
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-[17px]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password" className="flex items-center gap-1.5">
                <LockIcon className="size-3.5" />
                Password
              </Label>
              <Input
                id="password"
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <div className="text-sm text-destructive">{error}</div>}
            <Button type="submit" disabled={isLoading} className="w-full gap-2">
              <ArrowRightIcon className="size-4" />
              {isLoading
                ? mode === "create-account"
                  ? "Creating account..."
                  : "Signing in..."
                : mode === "create-account"
                ? "Create account"
                : "Sign in"}
            </Button>
            <p className="text-[13px] text-muted-foreground">
              {mode === "create-account"
                ? "Already have an account? Choose Sign in above."
                : "New to Dueboard? Choose Create account above."}
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
