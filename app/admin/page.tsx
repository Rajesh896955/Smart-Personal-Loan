
// this page Dashbaord working all code
"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  collection,
  getDocs,
  query,
  where,
  doc,
  setDoc,
  deleteDoc,
  Timestamp,
  type FirestoreError,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import Sidebar from "@/app/components/sidebar";
import { PaymentAmountSection } from "@/app/payment-amount/page";
import {
  getCachedTeamMembers,
  setCachedTeamMembers,
  getCachedClients,
  type CachedTeamMember,
} from "@/lib/dataCache";

interface TestingDoc {
  id: string;
  email: string;
  password?: string;
  role: string;
  name?: string;
  phone?: string;
  teamMemberId?: string;
  workLocation?: string;
  status?: string;
  gender?: string;
  employmentType?: string;
  createdBy?: string;
  createdAt?: string;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, loading: authLoading, logout } = useAuth();

  // Instant data from memory cache
  const cachedMembers = useMemo(() => getCachedTeamMembers() || [], []);
  const cachedClientsList = useMemo(() => getCachedClients(), []);
  const [docs, setDocs] = useState<TestingDoc[]>(cachedMembers as unknown as TestingDoc[]);
  const [totalClients, setTotalClients] = useState<number | null>(
    cachedClientsList ? cachedClientsList.length : null
  );
  const [totalAmountGiven, setTotalAmountGiven] = useState<number | null>(
    cachedClientsList
      ? cachedClientsList.reduce((sum, c) => sum + (Number(c.loanAmount) || 0), 0)
      : null
  );
  const [totalPaid, setTotalPaid] = useState<number | null>(null);
  const [paymentPaidDocs, setPaymentPaidDocs] = useState<
    Array<{ paidAmount: number; paidDate: Date | null }>
  >([]);
  const [dateFilter, setDateFilter] = useState<string>("today");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
  }, []);
  const [loadingDocs, setLoadingDocs] = useState<boolean>(cachedMembers.length === 0);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [successMsg, setSuccessMsg] = useState<string>("");
  const [showPasswords, setShowPasswords] = useState<{ [key: string]: boolean }>({});

  // View & Delete Modal States
  const [viewingDoc, setViewingDoc] = useState<TestingDoc | null>(null);
  const [docToDelete, setDocToDelete] = useState<TestingDoc | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Modal Dialog state for adding new user with full 28 fields
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalName, setModalName] = useState("");
  const [modalEmail, setModalEmail] = useState("");
  const [modalPassword, setModalPassword] = useState("");
  const [modalRole, setModalRole] = useState("viewer");
  const [modalLocation, setModalLocation] = useState("Pune");
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Helper to extract phone from any candidate field or type
  const extractPhone = (data: Record<string, unknown>): string => {
    if (!data || typeof data !== "object") return "";
    const candidateKeys = [
      "phone", "phoneNumber", "phone_number", "mobile", "mobileNumber",
      "contact", "contactNumber", "Phone", "PhoneNumber", "Mobile", "Contact", "phoneNo"
    ];
    for (const key of candidateKeys) {
      if (data[key] !== undefined && data[key] !== null) {
        const str = String(data[key]).trim();
        if (str && str !== "null" && str !== "undefined") return str;
      }
    }
    return "";
  };

  // Helper to map snapshot
  const mapDoc = (d: { id: string; data: () => Record<string, unknown> }): TestingDoc => {
    const data = d.data();
    let createdStr = "";
    if (data.createdAt) {
      if (typeof (data.createdAt as { toDate?: () => Date }).toDate === "function") {
        createdStr = (data.createdAt as { toDate: () => Date }).toDate().toLocaleString();
      } else {
        createdStr = String(data.createdAt);
      }
    }
    return {
      id: d.id,
      email: (data.email as string) || "",
      password: (data.password as string) || "",
      role: (data.role as string) || "user",
      name: (data.name as string) || "",
      phone: extractPhone(data),
      teamMemberId: (data.teamMemberId as string) || "",
      workLocation: (data.workLocation as string) || "",
      status: (data.status as string) || "active",
      gender: (data.gender as string) || "",
      employmentType: (data.employmentType as string) || "full_time",
      createdBy: (data.createdBy as string) || "admin",
      createdAt: createdStr,
    };
  };

  // Re-usable refresh function with caching
  const refreshTestingDocs = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, "users"));
      setErrorMsg("");
      const list: TestingDoc[] = [];
      snap.forEach((d) => {
        list.push(mapDoc(d));
      });
      setDocs(list);
      setCachedTeamMembers(list as unknown as CachedTeamMember[]);
    } catch (err: unknown) {
      const error = err as FirestoreError;
      const msg = error?.message || String(err);
      if (msg.includes("NOT_FOUND") || msg.includes("not exist") || error?.code === "not-found") {
        setErrorMsg("Firestore Database (default) Firebase project me create nahi hai. Firebase Console par jakar 'Create Database' karein.");
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  const isAdmin = user?.role === "admin";
  const isView = user?.role === "view" || user?.role === "viewer";

  // Single fetch on mount or stale-while-revalidate
  useEffect(() => {
    let isMounted = true;
    if (!authLoading && user && (user.role === "admin" || user.role === "view" || user.role === "viewer")) {
      getDocs(collection(db, "users"))
        .then((snap) => {
          if (!isMounted) return;
          const list: TestingDoc[] = [];
          snap.forEach((d) => {
            list.push(mapDoc(d));
          });
          setDocs(list);
          setCachedTeamMembers(list as unknown as CachedTeamMember[]);
          setLoadingDocs(false);
        })
        .catch((err: unknown) => {
          if (!isMounted) return;
          const error = err as FirestoreError;
          const msg = error?.message || String(err);
          if (msg.includes("NOT_FOUND") || msg.includes("not exist") || error?.code === "not-found") {
            setErrorMsg("Firestore Database (default) Firebase project me create nahi hai. Firebase Console par jakar 'Create Database' karein.");
          } else {
            setErrorMsg(msg);
          }
          setLoadingDocs(false);
        });

      getDocs(collection(db, "clients"))
        .then((snap) => {
          if (!isMounted) return;
          setTotalClients(snap.size);
          let sum = 0;
          snap.forEach((d) => {
            const data = d.data();
            sum += Number(data.loanAmount) || 0;
          });
          setTotalAmountGiven(sum);
        })
        .catch(() => { });

      getDocs(collection(db, "payment_paid"))
        .then((snap) => {
          if (!isMounted) return;
          let paidSum = 0;
          const parsedDocs: Array<{ paidAmount: number; paidDate: Date | null }> = [];
          snap.forEach((d) => {
            const data = d.data();
            const amt = Number(data.paidAmount) || 0;
            paidSum += amt;

            const rawDate = data.paidDate;
            let parsedDate: Date | null = null;
            if (rawDate && typeof rawDate.toDate === "function") {
              parsedDate = rawDate.toDate();
            } else if (rawDate instanceof Date) {
              parsedDate = rawDate;
            } else if (typeof rawDate === "string" || typeof rawDate === "number") {
              const dt = new Date(rawDate);
              if (!Number.isNaN(dt.getTime())) parsedDate = dt;
            }
            parsedDocs.push({ paidAmount: amt, paidDate: parsedDate });
          });
          setTotalPaid(paidSum);
          setPaymentPaidDocs(parsedDocs);
        })
        .catch(() => { });
    }
    return () => {
      isMounted = false;
    };
  }, [authLoading, user]);

  // Handle Add User to 'testing' with full 28 fields (Only admin can perform this)
  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      setErrorMsg("Permission Denied: Aapka role 'view' hai. Naye users add karne ka access sirf admin ke paas hai.");
      return;
    }
    if (!modalName.trim() || !modalEmail.trim() || !modalPassword.trim()) {
      setErrorMsg("Please fill in Full Name, Email ID, and Password.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const generatedTeamId = `TM-${Math.floor(100000 + Math.random() * 900000)}`;
      const generatedUid = `UID-${Date.now()}`;
      const now = Timestamp.now();

      // Exact 28-field structure requested by user
      const fullMemberPayload = {
        createdAt: now,
        createdBy: user?.email || "admin",
        dateOfBirth: Timestamp.fromDate(new Date("2002-10-30T10:03:00+05:30")),
        email: modalEmail.trim().toLowerCase(),
        emailNotificationsEnabled: true,
        employmentType: "full_time",
        failedLoginAttempts: 0,
        gender: "male",
        isEmailVerified: false,
        joiningDate: now,
        lastActionAt: null,
        lastLoginAt: null,
        lastPasswordResetAt: null,
        loginCount: 0,
        name: modalName.trim(),
        password: modalPassword.trim(),
        passwordLastChangedAt: null,
        permissions: [],
        phone: "",
        profileImage: "",
        role: modalRole, // "admin" or "viewer"
        smsNotificationsEnabled: true,
        status: "active",
        teamMemberId: generatedTeamId,
        totalBookingsHandled: 0,
        totalVenuesManaged: 0,
        uid: generatedUid,
        updatedAt: now,
        updatedBy: user?.email || "admin",
        workLocation: modalLocation.trim() || "Pune",
      };

      await setDoc(doc(db, "users", generatedTeamId), fullMemberPayload);

      setSuccessMsg(`User '${modalName}' successfully added with role '${modalRole}' to 'testing' collection! (ID: ${generatedTeamId})`);
      setModalName("");
      setModalEmail("");
      setModalPassword("");
      setModalRole("viewer");
      setModalLocation("Pune");
      setIsModalOpen(false);
      await refreshTestingDocs();
    } catch (err: unknown) {
      const error = err as FirestoreError;
      setErrorMsg(error?.message || "Failed to add user to database.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Confirm Delete User from 'testing' collection
  const handleConfirmDelete = async () => {
    if (!docToDelete) return;
    if (!isAdmin) {
      setErrorMsg("Permission Denied: Aapka role 'view' hai. Record delete karne ka access sirf admin ke paas hai.");
      setDocToDelete(null);
      return;
    }

    setIsDeleting(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      await deleteDoc(doc(db, "users", docToDelete.id));
      setSuccessMsg(`User '${docToDelete.name || docToDelete.email}' successfully deleted.`);
      setDocToDelete(null);
      await refreshTestingDocs();
    } catch (err: unknown) {
      const error = err as FirestoreError;
      setErrorMsg(error?.message || "Failed to delete document.");
    } finally {
      setIsDeleting(false);
    }
  };

  const togglePasswordVisibility = (id: string) => {
    setShowPasswords((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const { filteredPaid, filterLabel } = useMemo(() => {
    const labelMap: Record<string, string> = {
      today: "Today's Revenue",
      yesterday: "Yesterday Paid",
      tomorrow: "Tomorrow Paid",
      this_week: "This Week Paid",
      last_week: "Last Week Paid",
      this_month: "This Month Paid",
      last_month: "Last Month Paid",
      this_year: "This Year Paid",
      last_year: "Last Year Paid",
      custom: "Custom Range Paid",
    };
    const label = labelMap[dateFilter] || "Today's Revenue";

    if (!now || totalPaid === null) {
      return { filteredPaid: null, filterLabel: label };
    }

    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
    const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

    let start: Date | null = null;
    let end: Date | null = null;

    switch (dateFilter) {
      case "today": {
        start = startOfDay(now);
        end = endOfDay(now);
        break;
      }
      case "yesterday": {
        const y = new Date(now);
        y.setDate(y.getDate() - 1);
        start = startOfDay(y);
        end = endOfDay(y);
        break;
      }
      case "tomorrow": {
        const t = new Date(now);
        t.setDate(t.getDate() + 1);
        start = startOfDay(t);
        end = endOfDay(t);
        break;
      }
      case "this_week": {
        const day = now.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        const s = new Date(now);
        s.setDate(now.getDate() + diffToMonday);
        const e = new Date(s);
        e.setDate(s.getDate() + 6);
        start = startOfDay(s);
        end = endOfDay(e);
        break;
      }
      case "last_week": {
        const day = now.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        const s = new Date(now);
        s.setDate(now.getDate() + diffToMonday - 7);
        const e = new Date(s);
        e.setDate(s.getDate() + 6);
        start = startOfDay(s);
        end = endOfDay(e);
        break;
      }
      case "this_month": {
        start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        break;
      }
      case "last_month": {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        break;
      }
      case "this_year": {
        start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
        break;
      }
      case "last_year": {
        start = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
        break;
      }
      case "custom": {
        if (customStartDate) {
          start = startOfDay(new Date(customStartDate));
        }
        if (customEndDate) {
          end = endOfDay(new Date(customEndDate));
        }
        break;
      }
    }

    const sum = paymentPaidDocs.reduce((acc, item) => {
      if (!item.paidDate) return acc;
      if (start && item.paidDate < start) return acc;
      if (end && item.paidDate > end) return acc;
      return acc + item.paidAmount;
    }, 0);

    return { filteredPaid: sum, filterLabel: label };
  }, [dateFilter, customStartDate, customEndDate, paymentPaidDocs, totalPaid, now]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-slate-500">
        <div className="flex items-center gap-3">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0545F0] border-t-transparent" />
          <span>Checking user permissions...</span>
        </div>
      </div>
    );
  }

  // Protected route check: allow 'admin', 'view', and 'viewer' roles
  if (!user || (user.role !== "admin" && user.role !== "view" && user.role !== "viewer")) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center text-slate-900">
        <div className="max-w-md space-y-4 rounded-2xl bg-white p-8 sm:p-10 border border-slate-200 shadow-xl">
          <div className="text-4xl"></div>
          <h1 className="text-2xl font-bold text-red-600">Access Restricted</h1>

          <div className="pt-2">
            <Link
              href="/login"
              className="inline-block rounded-xl bg-[#0545F0] hover:bg-blue-700 px-6 py-2.5 text-xs font-bold text-white transition-colors shadow-xs"
            >
              Go to Login Page
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const adminCount = docs.filter((d) => d.role.toLowerCase() === "admin").length;
  const viewCount = docs.filter((d) => d.role.toLowerCase() === "view" || d.role.toLowerCase() === "viewer").length;
  const otherCount = docs.length - adminCount - viewCount;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 font-sans">
      {/* Reusable Sidebar */}
      <Sidebar />

      {/* Main Body */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="min-h-16 sm:min-h-20 py-3 bg-white border-b border-slate-200 px-6 sm:px-10 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30">
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2.5">
              <span>Admin Dashboard</span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Select Date Filter"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 shadow-xs focus:border-[#0545F0] focus:outline-none"
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="this_week">This Week</option>
              <option value="last_week">Last Week</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="this_year">This Year</option>
              <option value="last_year">Last Year</option>
              <option value="custom">Custom Range</option>
            </select>

            {dateFilter === "custom" && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Start Date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 shadow-xs focus:border-[#0545F0] focus:outline-none"
                />
                <span className="text-xs font-semibold text-slate-500">to</span>
                <input
                  type="date"
                  aria-label="End Date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 shadow-xs focus:border-[#0545F0] focus:outline-none"
                />
              </div>
            )}
          </div>
        </header>

        {/* Main Content */}
        <main className="px-6 sm:px-10 pt-3 sm:pt-4 pb-6 sm:pb-10 space-y-8 flex-1 max-w-7xl w-full">
          {/* Alerts */}
          {errorMsg && (
            <div className="rounded-xl bg-amber-50 p-4 border border-amber-300 text-xs text-amber-900 space-y-2">
              <div className="font-bold text-amber-800">⚠️ Firestore Notification:</div>
              <p>{errorMsg}</p>
              {errorMsg.includes("create nahi hai") && (
                <a
                  href="https://console.firebase.google.com/project/shoplokalo/firestore"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-[#0545F0] font-bold inline-block"
                >
                  Open Firebase Console to Create Database ↗
                </a>
              )}
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl bg-emerald-50 p-3.5 text-xs text-emerald-800 border border-emerald-200 font-medium">
              {successMsg}
            </div>
          )}

          {/* Stats Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">Customers</div>
              <div className="text-xl font-black text-[#0545F0] mt-2">
                {totalClients !== null ? totalClients : "—"}
              </div>

            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">Total Investment</div>
              <div className="text-xl font-black text-emerald-600 mt-2">
                {totalAmountGiven !== null
                  ? `₹${totalAmountGiven.toLocaleString("en-IN")}`
                  : "—"}
              </div>

            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">Documents</div>
              <div className="text-xl font-black text-slate-900 mt-2">{docs.length}</div>

            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">Admins</div>
              <div className="text-xl font-black text-black mt-2">{adminCount}</div>

            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">Viewers</div>
              <div className="text-xl font-black text-black mt-2">{viewCount}</div>

            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">Total Received Amount</div>
              <div className="text-xl font-black text-emerald-600 mt-2">
                {totalPaid !== null
                  ? `₹${totalPaid.toLocaleString("en-IN")}`
                  : "—"}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs">
              <div className="text-sm font-bold text-black">{filterLabel}</div>
              <div className="text-xl font-black text-[#0545F0] mt-2">
                {filteredPaid !== null
                  ? `₹${filteredPaid.toLocaleString("en-IN")}`
                  : "—"}
              </div>
            </div>
          </div>

          {/* Paid Payments Section */}
          <PaymentAmountSection
            externalDateFilter={dateFilter}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
          />

          {/* Delete Confirmation Popup Modal */}
          {docToDelete && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
              <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden p-6 text-center space-y-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Are you sure you want to delete?
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Aap <strong className="text-slate-800">{docToDelete.name || docToDelete.email}</strong> ko delete karna chahte hain? Agar aap Yes karenge to record delete ho jayega.
                  </p>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Name:</span>
                    <span className="font-semibold text-slate-800">{docToDelete.name || "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Email:</span>
                    <span className="font-mono text-slate-700">{docToDelete.email}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Role:</span>
                    <span className="font-mono font-bold uppercase text-[#0545F0]">{docToDelete.role}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => setDocToDelete(null)}
                    className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    No, Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={handleConfirmDelete}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer transition-colors shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <>
                        <div className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        <span>Deleting...</span>
                      </>
                    ) : (
                      <>
                        <span>Yes, Delete</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* View Details Modal */}
          {viewingDoc && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
              <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
                <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-blue-50 text-[#0545F0] flex items-center justify-center font-bold text-base border border-blue-200">
                      {viewingDoc.name ? viewingDoc.name.charAt(0).toUpperCase() : "U"}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{viewingDoc.name || "User Details"}</h3>
                      <p className="text-xs text-slate-500 font-mono">{viewingDoc.email}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingDoc(null)}
                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center text-lg font-semibold transition-colors cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Role</div>
                      <div className="mt-1">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-mono font-bold uppercase bg-blue-50 text-[#0545F0] border border-blue-200">
                          {viewingDoc.role}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Status</div>
                      <div className="mt-1">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold capitalize bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {viewingDoc.status || "active"}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Team Member ID</div>
                      <div className="mt-1 font-mono font-bold text-slate-800 text-xs">
                        {viewingDoc.teamMemberId || viewingDoc.id}
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Phone</div>
                      <div className="mt-1 font-mono text-slate-800 text-xs">
                        {viewingDoc.phone || "—"}
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Work Location</div>
                      <div className="mt-1 font-semibold text-slate-800 text-xs">
                        {viewingDoc.workLocation || "Pune"}
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Employment Type</div>
                      <div className="mt-1 font-medium text-slate-800 text-xs capitalize">
                        {(viewingDoc.employmentType || "full_time").replace("_", " ")}
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Gender</div>
                      <div className="mt-1 font-medium text-slate-800 text-xs capitalize">
                        {viewingDoc.gender || "male"}
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Created By</div>
                      <div className="mt-1 font-mono text-slate-700 text-xs">
                        {viewingDoc.createdBy || "admin"}
                      </div>
                    </div>
                  </div>

                  {viewingDoc.createdAt && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-bold uppercase tracking-wider text-[11px]">Created At</span>
                      <span className="font-mono text-slate-700">{viewingDoc.createdAt}</span>
                    </div>
                  )}
                </div>

                <div className="p-4 border-t border-slate-100 flex items-center justify-end bg-slate-50/50">
                  <button
                    type="button"
                    onClick={() => setViewingDoc(null)}
                    className="px-5 py-2 rounded-xl bg-[#0545F0] hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

        </main>
      </div>
    </div>
  );
}
