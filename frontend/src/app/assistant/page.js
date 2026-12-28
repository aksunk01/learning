"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchCourses } from "@/lib/courses-api";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { askQuestionStream } from "@/lib/assistant-api";
import { fetchConversation, fetchConversations, deleteConversation } from "@/lib/conversations-api";
import {
  BookOpenIcon,
  PlusIcon,
  SearchIcon,
  SendIcon,
  SparklesIcon,
  Square,
  Trash2Icon,
} from "lucide-react";

const AUTO_FOCUS_VALUE = "auto";

export default function AssistantPage() {
  const [courses, setCourses] = useState([]);
  const [selectedCourseId, setSelectedCourseId] = useState(AUTO_FOCUS_VALUE);
  const [isCoursesLoading, setIsCoursesLoading] = useState(true);
  const [coursesError, setCoursesError] = useState("");
  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [chatError, setChatError] = useState("");
  const [conversations, setConversations] = useState([]);
  const [selectedConversationId, setSelectedConversationId] = useState(null);
  const [isConversationsLoading, setIsConversationsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const chatScrollRef = useRef(null);
  const shouldAutoScrollRef = useRef(true);
  const abortControllerRef = useRef(null);
  const router = useRouter();

  const getCourseLabel = (courseId) => {
    const course = courses.find((c) => c.id === courseId);
    if (!course) return null;
    return course.code ? `${course.code} — ${course.name}` : course.name;
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
  };

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 24;
  };

  const refreshConversations = async (token) => {
    try {
      const data = await fetchConversations(token);
      setConversations(data);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        localStorage.removeItem("access_token");
        router.push("/login");
      }
    }
  };

  const handleNewConversation = () => {
    shouldAutoScrollRef.current = true;
    setSelectedConversationId(null);
    setMessages([]);
    setChatError("");
  };

  const handleSelectConversation = async (conversationId) => {
    if (conversationId === selectedConversationId) return;

    const token = localStorage.getItem("access_token");
    setChatError("");

    try {
      const conversation = await fetchConversation(conversationId, token);
      shouldAutoScrollRef.current = true;
      setSelectedConversationId(conversation.id);
      setSelectedCourseId(conversation.course_id || AUTO_FOCUS_VALUE);
      setMessages(
        conversation.messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          sources: message.sources || []
        }))
      );
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        localStorage.removeItem("access_token");
        router.push("/login");
      } else {
        setChatError("Failed to load conversation.");
      }
    }
  };

  const handleDeleteConversation = async (event, conversationId) => {
    event.stopPropagation();

    const token = localStorage.getItem("access_token");

    try {
      await deleteConversation(conversationId, token);
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));

      if (conversationId === selectedConversationId) {
        handleNewConversation();
      }
    } catch {
      setChatError("Failed to delete conversation.");
    }
  };

  const handleSendMessage = async () => {
    if (!inputValue.trim()) return;
    if (isGenerating) return;

    const trimmedInput = inputValue.trim();
    const courseId = selectedCourseId === AUTO_FOCUS_VALUE ? null : selectedCourseId;

    const newUserMessage = {
      id: Date.now().toString(),
      role: "user",
      content: trimmedInput
    };

    const assistantMessageId = `${Date.now()}-assistant`;

    shouldAutoScrollRef.current = true;
    setMessages(prevMessages => [...prevMessages, newUserMessage]);
    setInputValue("");
    setIsGenerating(true);
    setChatError("");

    const token = localStorage.getItem("access_token");
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const upsertAssistantMessage = (updates) => {
      setMessages(prevMessages => {
        const exists = prevMessages.some(message => message.id === assistantMessageId);

        if (!exists) {
          return [
            ...prevMessages,
            { id: assistantMessageId, role: "assistant", content: "", sources: [], courseId: null, ...updates }
          ];
        }

        return prevMessages.map(message =>
          message.id === assistantMessageId ? { ...message, ...updates } : message
        );
      });
    };

    try {
      const result = await askQuestionStream(trimmedInput, token, {
        conversationId: selectedConversationId,
        courseId,
        signal: controller.signal,
        onConversation: (conversationId) => {
          setSelectedConversationId(conversationId);
        },
        onSources: (sources, usedCourseId) => upsertAssistantMessage({ sources, courseId: usedCourseId }),
        onToken: (_delta, fullText) => upsertAssistantMessage({ content: fullText })
      });

      if (result?.aborted && !result.answer) {
        upsertAssistantMessage({ content: "Response cancelled." });
      }

      refreshConversations(token);
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        localStorage.removeItem("access_token");
        router.push("/login");
      } else {
        setChatError("Failed to get an answer. Please try again.");
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    if (!shouldAutoScrollRef.current) return;

    // An instant jump rather than scrollIntoView({behavior: "smooth"}):
    // streaming fires this on every token, and a smooth scroll re-triggered
    // that often never finishes animating, so it fights (and wins against)
    // any attempt to scroll away mid-stream regardless of the ref above.
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isGenerating]);

  useEffect(() => {
    const token = localStorage.getItem("access_token");

    if (!token) {
      // Redirect to login page if no token
      router.push("/login");
      return;
    }

    const fetchCoursesData = async () => {
      try {
        const data = await fetchCourses(token);
        setCourses(data);
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          // Authentication error
          localStorage.removeItem("access_token");
          router.push("/login");
        } else {
          setCoursesError("Failed to load courses");
        }
      } finally {
        setIsCoursesLoading(false);
      }
    };

    const loadConversationsData = async () => {
      setIsConversationsLoading(true);

      try {
        const data = await fetchConversations(token);
        setConversations(data);
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          localStorage.removeItem("access_token");
          router.push("/login");
        }
      } finally {
        setIsConversationsLoading(false);
      }
    };

    fetchCoursesData();
    loadConversationsData();
  }, [router]);

  const handleCourseChange = (value) => {
    setSelectedCourseId(value);
  };

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter((c) => (c.title || "New conversation").toLowerCase().includes(query));
  }, [conversations, searchQuery]);

  const { todayConversations, earlierConversations } = useMemo(() => {
    const todayKey = new Date().toDateString();
    const today = [];
    const earlier = [];

    for (const conversation of filteredConversations) {
      if (new Date(conversation.updated_at).toDateString() === todayKey) {
        today.push(conversation);
      } else {
        earlier.push(conversation);
      }
    }

    return { todayConversations: today, earlierConversations: earlier };
  }, [filteredConversations]);

  const selectedConversation = conversations.find((c) => c.id === selectedConversationId);

  const renderConversationRow = (conversation) => (
    <div
      key={conversation.id}
      role="button"
      tabIndex={0}
      onClick={() => handleSelectConversation(conversation.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleSelectConversation(conversation.id);
        }
      }}
      className={`group flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 cursor-pointer ${
        conversation.id === selectedConversationId
          ? "bg-accent text-accent-foreground"
          : "hover:bg-accent/50"
      }`}
    >
      <SparklesIcon
        className={`size-3.5 shrink-0 ${conversation.id === selectedConversationId ? "text-foreground" : "text-muted-foreground"}`}
      />
      <span className="flex-1 truncate text-[13px] font-semibold text-foreground">
        {conversation.title || "New conversation"}
      </span>
      <button
        type="button"
        aria-label="Delete conversation"
        className="shrink-0 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
        onClick={(event) => handleDeleteConversation(event, conversation.id)}
      >
        <Trash2Icon className="size-3.5" />
      </button>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <div className="flex flex-1 flex-col gap-[23px] overflow-hidden px-9 py-[26px] pb-24 md:pb-[26px]">
        <div className="flex shrink-0 items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <p className="font-mono text-[11px] uppercase text-muted-foreground">Workspace</p>
            <h1 className="text-[39px] leading-[44px] font-bold tracking-tight text-foreground">AI Assistant</h1>
            <p className="text-[15px] text-muted-foreground">Ask about course materials and get answers with sources.</p>
          </div>
          <button
            type="button"
            onClick={handleNewConversation}
            className="flex shrink-0 items-center gap-2 rounded-lg bg-primary px-3 py-[9px] text-[13px] font-semibold text-primary-foreground"
          >
            <PlusIcon className="size-4" />
            New chat
          </button>
        </div>

        <div className="flex flex-1 min-h-0 gap-[15px]">
          {/* Conversation history sidebar */}
          <aside className="hidden md:flex md:w-64 shrink-0 flex-col gap-[13px] rounded-[14px] border border-border bg-card p-[15px] min-h-0">
            <p className="font-mono text-[11px] uppercase text-muted-foreground">Chat history</p>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5 shrink-0">
              <SearchIcon className="size-4 text-muted-foreground" />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Find a conversation"
                className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
            <div className="h-px w-full bg-border shrink-0" />
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
              {isConversationsLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : filteredConversations.length > 0 ? (
                <>
                  {todayConversations.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <p className="font-mono text-[11px] uppercase text-muted-foreground">Today</p>
                      {todayConversations.map(renderConversationRow)}
                    </div>
                  )}
                  {earlierConversations.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <p className="font-mono text-[11px] uppercase text-muted-foreground">Earlier</p>
                      {earlierConversations.map(renderConversationRow)}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground px-1">No conversations yet</p>
              )}
            </div>
          </aside>

          {/* Conversation area */}
          <div className="flex flex-1 min-w-0 min-h-0 flex-col rounded-[14px] border border-border bg-card p-[19px]">
            <div className="flex shrink-0 items-center justify-between gap-3">
              <h2 className="truncate text-[22px] font-bold text-foreground">
                {selectedConversation?.title || "New conversation"}
              </h2>
              <div className="shrink-0">
                {isCoursesLoading ? (
                  <Skeleton className="h-8 w-40" />
                ) : coursesError ? (
                  <p className="text-sm text-destructive">{coursesError}</p>
                ) : (
                  <Select value={selectedCourseId} onValueChange={handleCourseChange}>
                    <SelectTrigger className="h-auto gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground">
                      <BookOpenIcon className="size-4" />
                      <SelectValue placeholder="Auto-detect" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={AUTO_FOCUS_VALUE}>Auto-detect</SelectItem>
                      {courses.map((course) => (
                        <SelectItem key={course.id} value={course.id}>
                          {course.code ? `${course.code} — ${course.name}` : course.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>

            <div className="my-[15px] h-px w-full bg-border shrink-0" />

            <div
              ref={chatScrollRef}
              onScroll={handleChatScroll}
              className="flex-1 min-h-0 overflow-y-auto"
            >
              {messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center">
                  <div className="max-w-md">
                    <h3 className="text-xl font-semibold text-foreground mb-2">Ask anything about your course materials</h3>
                    <p className="text-muted-foreground">
                      Ask a question and the right course will be detected automatically, or focus on a specific course above.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-[15px]">
                  {messages.map((message) => (
                    <div key={message.id}>
                      {message.role === "user" ? (
                        <div className="rounded-[10px] bg-muted p-[15px]">
                          <p className="font-mono text-[11px] uppercase text-muted-foreground mb-1">You</p>
                          <p className="text-[15px] font-semibold text-foreground whitespace-pre-wrap">{message.content}</p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2.5">
                          <div className="flex items-center gap-2">
                            <SparklesIcon className="size-4 text-foreground" />
                            <p className="font-bold text-foreground">Dueboard Assistant</p>
                          </div>
                          <p className="text-[15px] text-foreground whitespace-pre-wrap">
                            {message.content || (isGenerating ? "Generating..." : "")}
                          </p>
                          {message.courseId && getCourseLabel(message.courseId) && (
                            <span className="inline-block w-fit rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                              {getCourseLabel(message.courseId)}
                            </span>
                          )}
                          {message.sources && message.sources.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {message.sources.map((source, index) => {
                                const parts = [];

                                if (source.file_name) {
                                  parts.push(source.file_name);
                                }

                                if (source.page_start || source.page_end) {
                                  if (source.page_start != null && source.page_end != null) {
                                    if (source.page_start === source.page_end) {
                                      parts.push(`Page ${source.page_start}`);
                                    } else {
                                      parts.push(`Pages ${source.page_start}–${source.page_end}`);
                                    }
                                  } else if (source.page_start != null) {
                                    parts.push(`Page ${source.page_start}`);
                                  } else if (source.page_end != null) {
                                    parts.push(`Page ${source.page_end}`);
                                  }
                                }

                                if (source.slide_number) {
                                  parts.push(`Slide ${source.slide_number}`);
                                }

                                if (source.section) {
                                  parts.push(`Section ${source.section}`);
                                }

                                return (
                                  <span
                                    key={index}
                                    className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground"
                                  >
                                    {parts.join(" · ")}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {isGenerating && messages[messages.length - 1]?.role !== "assistant" && (
                    <div className="flex items-center gap-2">
                      <SparklesIcon className="size-4 text-foreground" />
                      <p className="text-muted-foreground">Generating...</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {chatError && (
              <p className="mt-2 shrink-0 text-sm text-destructive">{chatError}</p>
            )}

            <div className="mt-[15px] shrink-0 flex items-center gap-2 rounded-[9px] border border-border bg-background px-[10px] py-2">
              <Textarea
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={
                  selectedCourseId !== AUTO_FOCUS_VALUE && getCourseLabel(selectedCourseId)
                    ? `Ask a follow-up about ${getCourseLabel(selectedCourseId)}…`
                    : "Ask a question about your course materials…"
                }
                className="min-h-0 h-auto flex-1 resize-none border-0 bg-transparent p-0 text-[13px] shadow-none focus-visible:ring-0"
                rows={1}
                disabled={isGenerating}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    handleSendMessage();
                  }
                }}
              />
              {isGenerating ? (
                <button
                  type="button"
                  onClick={handleStopGenerating}
                  aria-label="Stop generating"
                  className="flex shrink-0 items-center justify-center rounded-lg border border-border bg-background px-3 py-[9px] text-foreground"
                >
                  <Square className="size-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendMessage}
                  disabled={!inputValue.trim()}
                  aria-label="Send message"
                  className="flex shrink-0 items-center justify-center rounded-lg bg-primary px-3 py-[9px] text-primary-foreground disabled:opacity-50"
                >
                  <SendIcon className="size-4" />
                </button>
              )}
            </div>
            <p className="mt-2 shrink-0 text-[11px] text-muted-foreground">
              Check important details against the original course materials.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
