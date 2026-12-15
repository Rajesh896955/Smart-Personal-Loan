"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, loginWithDatabase, logout } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setIsSubmitting(true);

    const res = await loginWithDatabase(email, password);
    setIsSubmitting(false);

    if (res.success) {
      setSuccessMsg(`Login successful as ${res.role || "user"}! Redirecting...`);
      if (res.role === "admin" || res.role === "view" || res.role === "viewer") {
        setTimeout(() => {
          router.push("/admin");
        }, 500);
      }
    } else {
      setErrorMsg(res.error || "Login failed. Please check your credentials.");
    }
  };

  const handleResetPassword = async () => {
    setErrorMsg("");
    setSuccessMsg("");

    if (!email.trim()) {
      setErrorMsg("Please enter your email above to receive password reset instructions.");
      return;
    }

    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSuccessMsg(`Password reset link has been sent to ${email}. Please check your inbox.`);
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMsg(error?.message || "Failed to send password reset email.");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <div className="flex items-center gap-3 text-slate-500 text-sm">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-900 border-t-transparent" />
          <span>Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between bg-white text-slate-900 font-sans selection:bg-blue-500 selection:text-white">
      {/* ── MAIN CONTENT AREA (SPLIT SCREEN) ── */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-2 items-center">
        {/* ── LEFT COLUMN: LOGIN FORM ── */}
        <div className="flex flex-col items-center justify-center px-6 sm:px-12 py-12 lg:py-16 w-full">
          <div className="w-full max-w-[360px] space-y-6">
            {/* Header / Title */}
            <div className="text-center space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                {user ? "Your Account" : "Login to your account"}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 font-normal">
                {user
                  ? "You are currently signed in"
                  : "Enter your email below to login to your account"}
              </p>
            </div>

            {/* Error Message */}
            {errorMsg && (
              <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200 font-medium">
                {errorMsg}
              </div>
            )}

            {/* Success Message */}
            {successMsg && (
              <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800 border border-emerald-200 font-medium">
                {successMsg}
              </div>
            )}

            {user ? (
              <div className="space-y-4 pt-2">
                <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 text-xs space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Email:</span>
                    <span className="font-semibold text-slate-900">{user.email}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Role:</span>
                    <span className="font-mono px-2 py-0.5 rounded bg-blue-50 text-[#0545F0] border border-blue-200 font-bold uppercase text-[10px]">
                      {user.role}
                    </span>
                  </div>
                </div>

                {(user.role === "admin" || user.role === "view" || user.role === "viewer") && (
                  <Link
                    href="/admin"
                    className="w-full block text-center rounded-lg bg-[#111827] hover:bg-black py-2.5 text-sm font-semibold text-white transition-colors"
                  >
                    Go to Dashboard ({user.role === "admin" ? "Admin Access" : "View Only"}) →
                  </Link>
                )}

                <button
                  onClick={logout}
                  className="w-full rounded-lg bg-slate-100 hover:bg-slate-200 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 transition-colors"
                >
                  Sign Out
                </button>

                <div className="text-center pt-2">
                  <Link
                    href="/"
                    className="text-xs text-slate-500 hover:text-slate-900 underline"
                  >
                    Back to Home
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Email Field */}
                <div>
                  <label className="block text-xs font-semibold text-slate-900 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="m@example.com"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 transition-all"
                  />
                </div>

                {/* Password Field with Eye Toggle */}
                <div>
                  <label className="block text-xs font-semibold text-slate-900 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder=""
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <svg
                          className="w-4 h-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"
                          />
                        </svg>
                      ) : (
                        <svg
                          className="w-4 h-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                          />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                {/* Login Button */}
                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full rounded-lg bg-[#111827] hover:bg-black py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 shadow-sm cursor-pointer"
                  >
                    {isSubmitting ? "Logging in..." : "Login"}
                  </button>
                </div>

                {/* Forgot Password Link */}
                <div className="text-center pt-2">
                  <span className="text-xs text-slate-500">
                    Forgot your password?{" "}
                  </span>
                  <button
                    type="button"
                    onClick={handleResetPassword}
                    className="text-xs font-semibold text-slate-900 hover:underline cursor-pointer"
                  >
                    Reset Password
                  </button>
                </div>

                <div className="text-center pt-1">
                  <Link
                    href="/"
                    className="text-xs text-slate-400 hover:text-slate-700 underline"
                  >
                    Back to Home
                  </Link>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* ── RIGHT COLUMN: /images/login.avif ILLUSTRATION ── */}
        <div className="hidden lg:flex items-center justify-center p-8 xl:p-12 h-full bg-[#FAFBFD]">
          <div className="relative w-full max-w-[580px] flex items-center justify-center">
            <Image
              src="/images/login.avif"
              alt="Login to your account"
              width={650}
              height={450}
              className="w-full h-auto object-contain select-none pointer-events-none"
              priority
            />
          </div>
        </div>
      </main>

      {/* ── BOTTOM FOOTER BAR (MATCHING SCREENSHOT) ── */}
      {/* <footer className="w-full bg-[#0B132B] text-slate-300 py-3.5 px-4 sm:px-8 border-t border-slate-800 text-[11px] sm:text-xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
         
        </div>
      </footer> */}
    </div>
  );
}