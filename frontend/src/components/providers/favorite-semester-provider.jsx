"use client";

import * as React from "react";
import { getCurrentUser, updateProfile } from "@/lib/auth-api";

const FavoriteSemesterContext = React.createContext({
  favoriteSemesterId: null,
  setFavoriteSemester: () => {},
});

export function FavoriteSemesterProvider({ children }) {
  const [favoriteSemesterId, setFavoriteSemesterId] = React.useState(null);

  React.useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    let isCancelled = false;

    getCurrentUser(token)
      .then((user) => {
        if (!isCancelled) setFavoriteSemesterId(user?.favorite_semester_id ?? null);
      })
      .catch(() => {
        // Favorite semester just stays at the default if this fails
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  const setFavoriteSemester = React.useCallback(async (semesterId) => {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    try {
      const updated = await updateProfile(token, { favorite_semester_id: semesterId });
      setFavoriteSemesterId(updated.favorite_semester_id ?? null);
    } catch {
      // Favorite star just doesn't update if this fails
    }
  }, []);

  const contextValue = React.useMemo(
    () => ({ favoriteSemesterId, setFavoriteSemester }),
    [favoriteSemesterId, setFavoriteSemester]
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
