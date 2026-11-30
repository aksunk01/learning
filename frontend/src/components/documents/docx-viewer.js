"use client";

import { useEffect, useRef, useState } from "react";

export function DocxViewer({ blob }) {
  const containerRef = useRef(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!blob || !containerRef.current) return;

    let isCancelled = false;
    const container = containerRef.current;

    const render = async () => {
      setError("");
      try {
        const { renderAsync } = await import("docx-preview");
        container.innerHTML = "";
        await renderAsync(blob, container, undefined, {
          ignoreWidth: true,
          ignoreHeight: true,
        });
      } catch (err) {
        if (!isCancelled) {
          setError(`Failed to render document: ${err.message}`);
        }
      }
    };

    render();

    return () => {
      isCancelled = true;
    };
  }, [blob]);

  return (
    <>
      {error && <p className="text-sm text-destructive p-4">{error}</p>}
      <div
        ref={containerRef}
        className="docx-viewer max-w-3xl mx-auto p-4 bg-white text-black overflow-hidden"
      />
    </>
  );
}
