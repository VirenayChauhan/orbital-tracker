"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { REGIME_COLORS } from "@/lib/constants";
import { REGIME_BY_CODE } from "@/types/satellite";

interface SearchBarProps {
  names: string[] | null;
  noradIds: Uint32Array | null;
  regimes: Uint8Array | null;
  onSelect: (satelliteIndex: number) => void;
}

interface SearchResult {
  index: number;
  name: string;
}

const MAX_RESULTS = 8;

export function SearchBar({
  names,
  noradIds,
  regimes,
  onSelect,
}: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const normalizedNames = useMemo(
    () => names?.map((name) => name.toLowerCase()) ?? null,
    [names],
  );

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (event.key === "/" && !isTyping) {
        event.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      } else if (
        event.key === "Escape" &&
        document.activeElement === inputRef.current
      ) {
        setQuery("");
        setIsOpen(false);
        inputRef.current?.blur();
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const results = useMemo<SearchResult[]>(() => {
    if (!names || !normalizedNames || query.trim().length === 0) {
      return [];
    }

    const needle = query.trim().toLowerCase();
    const matches: SearchResult[] = [];

    for (let index = 0; index < names.length; index += 1) {
      if (normalizedNames[index].includes(needle)) {
        matches.push({ index, name: names[index] });
        if (matches.length >= 200) {
          break;
        }
      }
    }

    matches.sort((a, b) => {
      const aStarts = normalizedNames[a.index].startsWith(needle) ? 0 : 1;
      const bStarts = normalizedNames[b.index].startsWith(needle) ? 0 : 1;
      if (aStarts !== bStarts) {
        return aStarts - bStarts;
      }
      return a.name.localeCompare(b.name);
    });

    return matches.slice(0, MAX_RESULTS);
  }, [names, normalizedNames, query]);

  const handleSelect = (result: SearchResult) => {
    onSelect(result.index);
    setQuery("");
    setIsOpen(false);
    setActiveIndex(0);
    inputRef.current?.blur();
  };

  const showDropdown = isOpen && query.trim().length > 0;
  const hasQuery = query.length > 0;

  return (
    <div className="relative">
      <GlassPanel
        as="div"
        className="flex items-center gap-2.5 px-3.5 py-3 transition-colors focus-within:border-sky-400/40"
      >
        <SearchIcon className="h-4 w-4 shrink-0 text-slate-500" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => {
            window.setTimeout(() => setIsOpen(false), 120);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && results.length > 0) {
              event.preventDefault();
              setActiveIndex((current) => (current + 1) % results.length);
            } else if (event.key === "ArrowUp" && results.length > 0) {
              event.preventDefault();
              setActiveIndex(
                (current) =>
                  (current - 1 + results.length) % results.length,
              );
            } else if (event.key === "Enter" && results[activeIndex]) {
              event.preventDefault();
              handleSelect(results[activeIndex]);
            } else if (event.key === "Escape") {
              setIsOpen(false);
            }
          }}
          placeholder="Search satellites…"
          aria-label="Search satellites by name"
          autoComplete="off"
          spellCheck={false}
          className="w-full min-w-0 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setActiveIndex(0);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-800 hover:text-slate-200"
          >
            <CloseIcon className="h-3 w-3" />
          </button>
        ) : (
          <kbd className="hidden shrink-0 rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 sm:block">
            /
          </kbd>
        )}
      </GlassPanel>

      {showDropdown && (
        <GlassPanel
          as="div"
          className="panel-enter absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden"
        >
          {results.length === 0 ? (
            <div className="px-4 py-5 text-center">
              <p className="text-xs text-slate-400">No matching objects</p>
              <p className="mt-1 text-[10px] text-slate-600">
                Try ISS, STARLINK, GPS, or a NORAD name
              </p>
            </div>
          ) : (
            <>
              <ul className="py-1">
                {results.map((result, index) => {
                  const regime =
                    REGIME_BY_CODE[regimes?.[result.index] ?? 0] ?? "LEO";
                  const noradId = noradIds?.[result.index];

                  return (
                    <li key={result.index}>
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => handleSelect(result)}
                        onMouseEnter={() => setActiveIndex(index)}
                        className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                          index === activeIndex
                            ? "bg-sky-400/10"
                            : "hover:bg-slate-800/50"
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: REGIME_COLORS[regime],
                            boxShadow: `0 0 8px ${REGIME_COLORS[regime]}`,
                          }}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-xs ${
                              index === activeIndex
                                ? "text-sky-100"
                                : "text-slate-200"
                            }`}
                          >
                            {result.name}
                          </span>
                          <span className="mt-0.5 block text-[9px] uppercase tracking-wider text-slate-500">
                            {regime}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-500">
                          {noradId ?? "—"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex items-center justify-between border-t border-slate-800/80 px-3 py-1.5 text-[9px] text-slate-600">
                <span>↑↓ navigate · Enter select</span>
                <span>{results.length} shown</span>
              </div>
            </>
          )}
        </GlassPanel>
      )}
    </div>
  );
}