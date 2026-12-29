"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { getCurrentUser, updateProfile } from "@/lib/auth-api";
import { fetchSemesters } from "@/lib/semesters-api";
import { formatDateKey } from "@/lib/date-helpers";

// Compare whole calendar days so the semester's last day still counts as current (Q12).
export function findCurrentSemester(semesters, now = new Date()) {
  const todayKey = formatDateKey(now);
  return (
    semesters.find((semester) => {
      if (!semester.start_date || !semester.end_date) return false;
      return semester.start_date.slice(0, 10) <= todayKey && todayKey <= semester.end_date.slice(0, 10);
    }) ?? null
  );
}

const FavoriteSemesterContext = React.createContext({
  favoriteSemesterId: null,
  setFavoriteSemester: () => {},
  semesters: [],
  effectiveSemesterId: null,
  semesterScopeStatus: "loading",
  refreshSemesterScope: () => {},
});

export function FavoriteSemesterProvider({ children }) {
  const pathname = usePathname();
  const [favoriteSemesterId, setFavoriteSemesterId] = React.useState(null);
  const [semesters, setSemesters] = React.useState([]);
  const [semesterScopeStatus, setSemesterScopeStatus] = React.useState("loading");

  const loadedTokenRef = React.useRef(undefined);
  const sessionGenRef = React.useRef(0);
  const loadGenRef = React.useRef(0);
  const favoriteGenRef = React.useRef(0);
  const readySessionGenRef = React.useRef(-1);
  const statusRef = React.useRef("loading");

  React.useEffect(() => {
    statusRef.current = semesterScopeStatus;
  }, [semesterScopeStatus]);

  const runLoad = React.useCallback(({ keepKnownGood }) => {
    const token = localStorage.getItem("access_token");
    const loadGen = ++loadGenRef.current;
    const sessionGen = sessionGenRef.current;
    const favGenAtStart = favoriteGenRef.current;

    if (!token) {
      setFavoriteSemesterId(null);
      setSemesters([]);
      setSemesterScopeStatus("ready");
      return;
    }

    if (!keepKnownGood) {
      setSemesterScopeStatus("loading");
    }

    Promise.allSettled([getCurrentUser(token), fetchSemesters(token)]).then(([userResult, semestersResult]) => {
      if (loadGen !== loadGenRef.current || sessionGen !== sessionGenRef.current) return;

      if (userResult.status === "fulfilled" && semestersResult.status === "fulfilled") {
        const user = userResult.value;
        setSemesters(semestersResult.value);
        if (favoriteGenRef.current === favGenAtStart) {
          setFavoriteSemesterId(user?.favorite_semester_id ?? null);
        }
        readySessionGenRef.current = sessionGen;
        setSemesterScopeStatus("ready");
      } else if (readySessionGenRef.current === sessionGen) {
        // Partial/full failure, but this session already had a known-good load: keep it.
        setSemesterScopeStatus("ready");
      } else {
        setSemesterScopeStatus("error");
      }
    });
  }, []);

  const refreshSemesterScope = React.useCallback(() => runLoad({ keepKnownGood: true }), [runLoad]);

  React.useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (token !== loadedTokenRef.current) {
      loadedTokenRef.current = token;
      ++sessionGenRef.current;
      setFavoriteSemesterId(null);
      setSemesters([]);
      runLoad({ keepKnownGood: false });
    } else if (statusRef.current === "error") {
      runLoad({ keepKnownGood: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const setFavoriteSemester = React.useCallback(async (semesterId) => {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    const sessionGen = sessionGenRef.current;
    const favGen = ++favoriteGenRef.current;

    try {
      const updated = await updateProfile(token, { favorite_semester_id: semesterId });
      if (sessionGen === sessionGenRef.current && favGen === favoriteGenRef.current) {
        setFavoriteSemesterId(updated.favorite_semester_id ?? null);
        return true;
      }
      return false;
    } catch {
      // Favorite star just doesn't update if this fails
      return false;
    }
  }, []);

  const effectiveSemesterId = React.useMemo(() => {
    const favoriteIsListed = favoriteSemesterId != null && semesters.some((s) => s.id === favoriteSemesterId);
    return favoriteIsListed ? favoriteSemesterId : (findCurrentSemester(semesters)?.id ?? null);
  }, [favoriteSemesterId, semesters]);

  const contextValue = React.useMemo(
    () => ({
      favoriteSemesterId,
      setFavoriteSemester,
      semesters,
      effectiveSemesterId,
      semesterScopeStatus,
      refreshSemesterScope,
    }),
    [favoriteSemesterId, setFavoriteSemester, semesters, effectiveSemesterId, semesterScopeStatus, refreshSemesterScope]
  );

  return (
    <FavoriteSemesterContext.Provider value={contextValue}>
      {children}
    </FavoriteSemesterContext.Provider>
  );
}

export function useFavoriteSemester() {
  return React.useContext(FavoriteSemesterContext);
}
