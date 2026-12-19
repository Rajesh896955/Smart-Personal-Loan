"use client";

import React, {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
  useMemo,
  useCallback,
} from "react";
import {
  collection,
  getDocs,
  query,
  where,
  type FirestoreError,
} from "firebase/firestore";
import { signInWithEmailAndPassword } from "firebase/auth";
import { db, auth } from "@/lib/firebase";

export interface DatabaseUser {
  id: string;
  email: string;
  name?: string;
  role: string;
  createdAt?: string;
}

interface AuthContextType {
  user: DatabaseUser | null;
  loading: boolean;
  dbError: string | null;
  loginWithDatabase: (
    email: string,
    password: string
  ) => Promise<{ success: boolean; role?: string; error?: string }>;
  logout: () => void;
}

const SESSION_STORAGE_KEY = "money_invest_db_user";
const AUTH_CHANGE_EVENT = "money_invest_auth_change";

// Helper functions for useSyncExternalStore to avoid hydration mismatch
function subscribeSession(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(AUTH_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(AUTH_CHANGE_EVENT, callback);
  };
}

function getSessionSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getServerSnapshot(): string | null {
  return null;
}

// Hydration-safe isMounted hook using useSyncExternalStore
function useIsMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  dbError: null,
  loginWithDatabase: async () => ({ success: false }),
  logout: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const isMounted = useIsMounted();
  const rawSession = useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSnapshot
  );

  const [dbError, setDbError] = useState<string | null>(null);

  // Parse user only after hydration to avoid SSR/client mismatch
  const user: DatabaseUser | null = useMemo(() => {
    if (!isMounted || !rawSession) return null;
    try {
      return JSON.parse(rawSession) as DatabaseUser;
    } catch {
      return null;
    }
  }, [isMounted, rawSession]);

  const loading = !isMounted;

  // Helper to format Firestore errors
  const parseFirestoreError = (err: unknown): string => {
    const error = err as FirestoreError;
    const msg = error?.message || String(err);
    if (msg.includes("NOT_FOUND") || msg.includes("not exist") || error?.code === "not-found") {
      return "Cloud Firestore database (default) abhi create nahi hai. Firebase Console me create karein.";
    }
    if (error?.code === "permission-denied") {
      return "Firestore Permission Denied: Firebase Console me jakar Rules allow karein.";
    }
    return msg;
  };

  // Login against Firebase Auth + collection 'users'
  const loginWithDatabase = useCallback(
    async (
      email: string,
      password: string
    ): Promise<{ success: boolean; role?: string; error?: string }> => {
      try {
        setDbError(null);
        const trimmedEmail = email.trim().toLowerCase();

        // Step 1: Validate through Firebase Authentication SDK
        let firebaseUid = "";
        let authSuccess = false;
        try {
          const authRes = await signInWithEmailAndPassword(auth, trimmedEmail, password);
          firebaseUid = authRes.user.uid;
          authSuccess = true;
        } catch {
          // Will check Firestore document password below as fallback
        }

        // Step 2: Query / Verify Firestore 'users' collection
        let docFound = false;
        let docId = firebaseUid || "";
        let docRole = "";
        let docName = "";
        let docPassword = "";
        let docStatus = "";

        try {
          const q = query(collection(db, "users"), where("email", "==", trimmedEmail));
          let snapshot = await getDocs(q);

          if (snapshot.empty) {
            // Fallback to full collection scan only if exact lowercase query returned empty
            snapshot = await getDocs(collection(db, "users"));
          }

          if (!snapshot.empty) {
            snapshot.forEach((docSnap) => {
              const data = docSnap.data();
              const docEmail = data.email ? String(data.email).trim().toLowerCase() : "";
              if (docEmail === trimmedEmail) {
                docFound = true;
                docId = docSnap.id;
                if (data.role) docRole = String(data.role).trim().toLowerCase();
                if (data.name) docName = String(data.name);
                if (data.status) docStatus = String(data.status).trim().toLowerCase();
                if (data.password !== undefined && data.password !== null) {
                  docPassword = String(data.password);
                }
              }
            });
          }
        } catch (firestoreErr: unknown) {
          const formatted = parseFirestoreError(firestoreErr);
          setDbError(formatted);
        }

        if (!docFound && !authSuccess) {
          return {
            success: false,
            error: "User collection 'users' me nahi mila. Kripya registered email enter karein.",
          };
        }

        if (docFound && docStatus && docStatus !== "active") {
          return {
            success: false,
            error: "Aapka account active nahi hai. Kripya admin se sampark karein.",
          };
        }

        // Validate password: via Firestore docPassword or via Firebase Auth
        const isPasswordCorrect = (docPassword !== "" && docPassword === password) || authSuccess;

        if (!isPasswordCorrect) {
          return {
            success: false,
            error: "Email ya Password galat hai. Kripya sahi credentials enter karein.",
          };
        }

        // Extract role from Firestore document (defaults to 'admin' for initial admin emails or 'view' for others)
        let resolvedRole = docRole;
        if (!resolvedRole) {
          resolvedRole = (trimmedEmail === "" 
          ) 
            ? "admin" 
            : "view";
        }

        // Login success - save session with role
        const activeUser: DatabaseUser = {
          id: docId || `user-${Date.now()}`,
          email: trimmedEmail,
          name: docName,
          role: resolvedRole,
          createdAt: new Date().toISOString(),
        };

        try {
          localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(activeUser));
          window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
        } catch {
          // ignore storage errors
        }

        return {
          success: true,
          role: activeUser.role,
        };
      } catch (err: unknown) {
        const formatted = parseFirestoreError(err);
        setDbError(formatted);
        return {
          success: false,
          error: formatted,
        };
      }
    },
    []
  );

  const logout = useCallback(() => {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        dbError,
        loginWithDatabase,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
