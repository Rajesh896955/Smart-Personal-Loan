"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    collection,
    getDocs,
    doc,
    setDoc,
    deleteDoc,
    Timestamp,
    type FirestoreError,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import Sidebar from "@/app/components/sidebar";
import {
    getCachedTeamMembers,
    setCachedTeamMembers,
    type CachedTeamMember,
} from "@/lib/dataCache";

interface TeamMemberRecord {
    id: string;
    name: string;
    email: string;
    password?: string;
    role: string;
    phone?: string;
    teamMemberId?: string;
    workLocation?: string;
    status?: string;
    gender?: string;
    createdAt?: string;
    createdBy?: string;
    uid?: string;
}

export default function TeamMemberPage() {
    const router = useRouter();
    const { user, loading: authLoading } = useAuth();

    // Instant team members from memory cache
    const initialMembers = useMemo(() => getCachedTeamMembers() || [], []);
    const [members, setMembers] = useState<TeamMemberRecord[]>(initialMembers as unknown as TeamMemberRecord[]);
    const [loadingMembers, setLoadingMembers] = useState<boolean>(initialMembers.length === 0);
    const [errorMsg, setErrorMsg] = useState<string>("");
    const [successMsg, setSuccessMsg] = useState<string>("");
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [filterRole, setFilterRole] = useState<string>("all");
    const [showPassword, setShowPassword] = useState<boolean>(false);
    const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

    // Delete Modal States
    const [memberToDelete, setMemberToDelete] = useState<TeamMemberRecord | null>(null);
    const [isDeleting, setIsDeleting] = useState<boolean>(false);

    // Form Fields for Add New Team Member
    const [name, setName] = useState<string>("");
    const [email, setEmail] = useState<string>("");
    const [password, setPassword] = useState<string>("");
    const [role, setRole] = useState<string>("viewer");
    const AVAILABLE_PERMISSIONS = [
        "View Live Site Traffic.",
        "View and Add Product in Inventory.",
        "View, Add, Edit and Delet Bundle Offers.",
        "View Distributor Inquiries.",
    ];
    const [permissions, setPermissions] = useState<string[]>(AVAILABLE_PERMISSIONS);
    const [phone, setPhone] = useState<string>("");
    const [workLocation, setWorkLocation] = useState<string>("Pune");
    const [gender, setGender] = useState<string>("male");
    const isAdmin = user?.role === "admin";
    const isView = user?.role === "view" || user?.role === "viewer";

    // Helper to format timestamps exactly as DD/MM/YYYY, HH:mm:ss
    const formatTimestamp = (dateObj: unknown): string => {
        if (!dateObj) return "—";
        let d: Date | null = null;
        if (typeof (dateObj as { toDate?: () => Date }).toDate === "function") {
            d = (dateObj as { toDate: () => Date }).toDate();
        } else if (dateObj instanceof Date) {
            d = dateObj;
        } else {
            const parsed = new Date(String(dateObj));
            if (!isNaN(parsed.getTime())) d = parsed;
        }
        if (!d) return String(dateObj);
        const day = String(d.getDate()).padStart(2, "0");
        const month = String(d.getMonth() + 1).padStart(2, "0");
        const year = d.getFullYear();
        const hours = String(d.getHours()).padStart(2, "0");
        const mins = String(d.getMinutes()).padStart(2, "0");
        const secs = String(d.getSeconds()).padStart(2, "0");
        return `${day}/${month}/${year}, ${hours}:${mins}:${secs}`;
    };

    // Helper to extract phone from any candidate field or type
    const extractPhone = (data: Record<string, unknown>): string => {
        if (!data || typeof data !== "object") return "";
        const candidateKeys = [
            "phone",
            "phoneNumber",
            "phone_number",
            "mobile",
            "mobileNumber",
            "mobile_number",
            "contact",
            "contactNumber",
            "contact_number",
            "Phone",
            "PhoneNumber",
            "Mobile",
            "Contact",
            "phoneNo",
            "PhoneNo",
            "tel",
            "telephone",
        ];
        for (const key of candidateKeys) {
            const val = data[key];
            if (val !== undefined && val !== null) {
                if (typeof val === "object" && !Array.isArray(val)) {
                    const inner = (val as Record<string, unknown>).number ?? (val as Record<string, unknown>).value ?? "";
                    if (String(inner).trim()) return String(inner).trim();
                }
                const str = String(val).trim();
                if (str && str !== "null" && str !== "undefined") return str;
            }
        }
        for (const [key, val] of Object.entries(data)) {
            const clean = key.toLowerCase().replace(/[^a-z]/g, "");
            if (
                clean === "phone" ||
                clean === "phonenumber" ||
                clean === "phoneno" ||
                clean === "mobile" ||
                clean === "mobilenumber" ||
                clean === "mobileno" ||
                clean === "contact" ||
                clean === "contactnumber" ||
                clean === "contactno"
            ) {
                if (val !== undefined && val !== null) {
                    const str = String(val).trim();
                    if (str && str !== "null" && str !== "undefined") return str;
                }
            }
        }
        return "";
    };

    // Helper to map snapshot
    const mapMemberDoc = (d: { id: string; data: () => Record<string, unknown> }): TeamMemberRecord => {
        const data = d.data();
        return {
            id: d.id,
            name: (data.name as string) || (data.email ? String(data.email).split("@")[0] : "Unnamed"),
            email: (data.email as string) || "",
            password: (data.password as string) || "",
            role: (data.role as string) || "Custom",
            phone: extractPhone(data),
            teamMemberId: (data.teamMemberId as string) || d.id,
            workLocation: (data.workLocation as string) || "Pune",
            status: (data.status as string) || "active",
            gender: (data.gender as string) || "male",
            createdAt: formatTimestamp(data.createdAt),
            createdBy: (data.createdBy as string) || "admin",
            uid: (data.uid as string) || "",
        };
    };

    const fetchMembers = useCallback(async () => {
        try {
            const snap = await getDocs(collection(db, "users"));
            setErrorMsg("");
            const list: TeamMemberRecord[] = [];
            snap.forEach((d) => {
                list.push(mapMemberDoc(d));
            });
            setMembers(list);
            setCachedTeamMembers(list as unknown as CachedTeamMember[]);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to load team members from 'testing' collection.");
        } finally {
            setLoadingMembers(false);
        }
    }, []);

    useEffect(() => {
        let isMounted = true;
        if (!authLoading && user && (user.role === "admin" || user.role === "view" || user.role === "viewer")) {
            getDocs(collection(db, "users"))
                .then((snap) => {
                    if (!isMounted) return;
                    const list: TeamMemberRecord[] = [];
                    snap.forEach((d) => {
                        list.push(mapMemberDoc(d));
                    });
                    setMembers(list);
                    setCachedTeamMembers(list as unknown as CachedTeamMember[]);
                    setLoadingMembers(false);
                })
                .catch((err: unknown) => {
                    if (!isMounted) return;
                    const error = err as FirestoreError;
                    setErrorMsg(error?.message || "Failed to load team members.");
                    setLoadingMembers(false);
                });
        }
        return () => {
            isMounted = false;
        };
    }, [authLoading, user]);

    const handleAddMember = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isAdmin) {
            setErrorMsg("Permission Denied: Only Admin can grant access to users.");
            return;
        }

        if (!name.trim() || !email.trim() || !password.trim()) {
            setErrorMsg("Please fill in Name, Email, and Password.");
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
                email: email.trim().toLowerCase(),
                gender: gender || "male",
                joiningDate: now,
                lastActionAt: null,
                lastLoginAt: null,
                lastPasswordResetAt: null,
                loginCount: 0,
                name: name.trim(),
                password: password.trim(),
                passwordLastChangedAt: null,
                permissions: permissions,
                phone: phone.trim(),
                profileImage: "",
                role: role, // "admin", "viewer", "accounts", "dispatch", etc.
                status: "active",
                teamMemberId: generatedTeamId,
                uid: generatedUid,
                updatedAt: now,
                updatedBy: user?.email || "admin",
                workLocation: workLocation.trim() || "Pune",
            };

            // Save into collection 'users' using Firebase auto-generated random document ID
            const newDocRef = doc(collection(db, "users"));
            await setDoc(newDocRef, fullMemberPayload);

            // Reset form fields
            setName("");
            setEmail("");
            setPassword("");
            setPhone("");
            setRole("viewer");
            setPermissions(AVAILABLE_PERMISSIONS);
            setWorkLocation("Pune");
            setIsModalOpen(false);

            // Refresh list
            await fetchMembers();
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to store user access in database.");
        } finally {
            setIsSubmitting(false);
        }
    };

    // Handle Delete Member Confirmation
    const handleConfirmDelete = async () => {
        if (!memberToDelete) return;
        if (!isAdmin) {
            setErrorMsg("Permission Denied: Only Admin can delete members.");
            setMemberToDelete(null);
            return;
        }

        setIsDeleting(true);
        setErrorMsg("");
        setSuccessMsg("");

        try {
            await deleteDoc(doc(db, "users", memberToDelete.id));
            setSuccessMsg(`Successfully deleted '${memberToDelete.name || memberToDelete.email}'.`);
            setMemberToDelete(null);
            await fetchMembers();
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to delete team member.");
        } finally {
            setIsDeleting(false);
        }
    };

    if (authLoading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-white text-slate-500">
                <div className="flex items-center gap-3">
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0545F0] border-t-transparent" />
                    <span>Verifying access permissions...</span>
                </div>
            </div>
        );
    }

    // Access check
    if (!user || (!isAdmin && !isView)) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center text-slate-900">
                <div className="max-w-md space-y-4 rounded-2xl bg-white p-8 sm:p-10 border border-slate-200 shadow-xl">
                    <div className="text-4xl">🚫</div>
                    <h1 className="text-2xl font-bold text-red-600">Access Restricted</h1>
                    <p className="text-sm text-slate-600">
                        Aapko is page ka access nahi hai. Sirf database <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-[#0545F0] font-bold">testing</code> collection me role <code className="font-mono font-bold text-slate-900">admin</code> ya <code className="font-mono font-bold text-slate-900">viewer</code> accounts hi access kar sakte hain.
                    </p>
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

    const filteredMembers = members.filter((m) => {
        const query = searchQuery.trim().toLowerCase();
        const matchesSearch =
            !query ||
            m.name.toLowerCase().includes(query) ||
            m.email.toLowerCase().includes(query) ||
            String(m.phone || "").toLowerCase().includes(query);

        const matchesRole =
            filterRole === "all" ||
            m.role.toLowerCase() === filterRole.toLowerCase() ||
            (filterRole === "viewer" && (m.role.toLowerCase() === "viewer" || m.role.toLowerCase() === "view"));

        return matchesSearch && matchesRole;
    });

    return (
        <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
            {/* Reusable Sidebar */}
            <Sidebar />

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col min-w-0">
                {/* Page Content */}
                <main className="px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-4 sm:pb-6 lg:pb-8 space-y-6 flex-1 w-full max-w-[1600px] mx-auto">
                    {/* Top Breadcrumb */}
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                        <svg className="w-4 h-4 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <rect x="3" y="3" width="18" height="18" rx="2" strokeWidth="2" />
                            <path d="M9 3v18" strokeWidth="2" />
                        </svg>
                        <span>Team Members</span>
                    </div>

                    {/* Page Heading */}
                    <div className="flex items-center justify-between">
                        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
                            Team Members
                        </h1>

                    </div>

                    {/* Notifications */}
                    {errorMsg && (
                        <div className="rounded-xl bg-red-50 p-4 border border-red-200 text-xs text-red-800 flex items-start gap-3">
                            <span className="text-base">⚠️</span>
                            <div>
                                <div className="font-bold">Error</div>
                                <div>{errorMsg}</div>
                            </div>
                        </div>
                    )}

                    {successMsg && (
                        <div className="rounded-xl bg-emerald-50 p-4 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-3">
                            <span className="text-base">✅</span>
                            <div>
                                <div className="font-bold">Success</div>
                                <div>{successMsg}</div>
                            </div>
                        </div>
                    )}

                    {/* Controls Toolbar: Search & Filter & Add Button */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1">
                        {/* Search bar + Dark Search Button */}
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search User by email or phone number..."
                                className="w-72 sm:w-80 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 focus:ring-1 focus:ring-slate-300 transition-all shadow-2xs"
                            />
                            <button
                                type="button"
                                onClick={() => { }}
                                className="flex items-center gap-2 bg-[#0B1528] hover:bg-slate-800 text-white font-semibold text-xs px-4 py-2 rounded-lg transition-colors cursor-pointer shadow-2xs"
                            >
                                <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <circle cx="11" cy="11" r="8" strokeWidth="2" />
                                    <path d="M21 21l-4.35-4.35" strokeWidth="2" strokeLinecap="round" />
                                </svg>
                                <span>Search</span>
                            </button>
                        </div>

                        {/* Right: Filter Dropdown + Add New Team Member Button */}
                        <div className="flex items-center gap-4 flex-wrap">
                            <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                                <span>Filter:</span>
                                <select
                                    value={filterRole}
                                    onChange={(e) => setFilterRole(e.target.value)}
                                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none cursor-pointer shadow-2xs"
                                >
                                    <option value="all">All Member Types</option>
                                    <option value="admin">Admin</option>
                                    <option value="viewer">Viewer</option>

                                </select>
                            </div>

                            {isAdmin && (
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(true)}
                                    className="flex items-center gap-1.5 bg-[#0B1528] hover:bg-slate-800 text-white font-bold text-xs px-4 py-2 rounded-lg transition-colors cursor-pointer shadow-2xs"
                                >
                                    <span className="text-base font-light leading-none">+</span>
                                    <span>Add New Team Member</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Team Members Table matching the provided UI */}
                    <div className="rounded-xl bg-white border border-slate-200 shadow-2xs overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-500 font-bold text-xs tracking-wider">
                                    <tr>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Name</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Email</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Gender</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Phone</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Created At</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">User Type</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Status</th>
                                        <th className="py-3 px-3 sm:px-4 whitespace-nowrap">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 text-slate-700">
                                    {loadingMembers ? (
                                        [1, 2, 3, 4, 5].map((i) => (
                                            <tr key={i} className="animate-pulse">
                                                <td className="py-3 px-3 sm:px-4">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className="h-8 w-8 rounded-full bg-slate-200 shrink-0"></div>
                                                        <div className="space-y-1">
                                                            <div className="h-3.5 w-24 bg-slate-200 rounded"></div>
                                                            <div className="h-2.5 w-14 bg-slate-100 rounded"></div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 sm:px-4"><div className="h-3.5 w-28 bg-slate-200 rounded"></div></td>
                                                <td className="py-3 px-3 sm:px-4"><div className="h-3.5 w-14 bg-slate-200 rounded"></div></td>
                                                <td className="py-3 px-3 sm:px-4"><div className="h-3.5 w-20 bg-slate-200 rounded"></div></td>
                                                <td className="py-3 px-3 sm:px-4">
                                                    <div className="space-y-1">
                                                        <div className="h-3 w-20 bg-slate-200 rounded"></div>
                                                        <div className="h-2.5 w-14 bg-slate-100 rounded"></div>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 sm:px-4"><div className="h-4 w-16 bg-slate-200 rounded-full"></div></td>
                                                <td className="py-3 px-3 sm:px-4"><div className="h-4 w-14 bg-slate-200 rounded-full"></div></td>
                                                <td className="py-3 px-3 sm:px-4 text-right"><div className="h-5 w-12 bg-slate-200 rounded ml-auto"></div></td>
                                            </tr>
                                        ))
                                    ) : filteredMembers.length === 0 ? (
                                        <tr>
                                            <td colSpan={8} className="py-12 text-center text-slate-400 font-medium text-sm">
                                                No team members found.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredMembers.map((m) => {
                                            const isActive = (m.status || "active").toLowerCase() === "active";
                                            return (
                                                <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                                                    {/* NAME */}
                                                    <td className="py-3 px-3 sm:px-4 font-bold text-slate-900 text-sm whitespace-nowrap">
                                                        {m.name}
                                                    </td>

                                                    {/* EMAIL */}
                                                    <td className="py-3 px-3 sm:px-4 text-slate-600 text-sm font-normal whitespace-nowrap">
                                                        {m.email}
                                                    </td>

                                                    {/* GENDER */}
                                                    <td className="py-3 px-3 sm:px-4 text-slate-600 text-sm capitalize font-normal whitespace-nowrap">
                                                        {m.gender || "Male"}
                                                    </td>

                                                    {/* PHONE */}
                                                    <td className="py-3 px-3 sm:px-4 text-slate-600 text-sm font-mono whitespace-nowrap">
                                                        {m.phone || "—"}
                                                    </td>

                                                    {/* CREATED AT */}
                                                    <td className="py-3 px-3 sm:px-4 whitespace-nowrap">
                                                        {m.createdAt && m.createdAt !== "—" ? (
                                                            <div className="flex flex-col">
                                                                <span className="text-slate-800 text-xs sm:text-sm font-medium font-mono">
                                                                    {m.createdAt.includes(",")
                                                                        ? m.createdAt.split(",")[0].trim()
                                                                        : m.createdAt}
                                                                </span>
                                                                {m.createdAt.includes(",") && (
                                                                    <span className="text-slate-400 text-[11px] font-mono mt-0.5">
                                                                        {m.createdAt.split(",").slice(1).join(",").trim()}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <span className="text-slate-400 font-mono text-sm">—</span>
                                                        )}
                                                    </td>

                                                    {/* USER TYPE */}
                                                    <td className="py-3 px-3 sm:px-4 text-slate-800 text-sm font-medium capitalize whitespace-nowrap">
                                                        {m.role || "Custom"}
                                                    </td>

                                                    {/* STATUS */}
                                                    <td className="py-3 px-3 sm:px-4 whitespace-nowrap">
                                                        <span
                                                            className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${isActive
                                                                ? "bg-emerald-100/70 text-emerald-700"
                                                                : "bg-red-100/70 text-red-600"
                                                                }`}
                                                        >
                                                            {m.status ? m.status.toUpperCase() : "ACTIVE"}
                                                        </span>
                                                    </td>

                                                    {/* ACTION */}
                                                    <td className="py-3 px-3 sm:px-4 text-left whitespace-nowrap">
                                                        <div className="flex items-center justify-start gap-2">
                                                            {/* View Button with Eye Icon matching image */}
                                                            <Link
                                                                href={`/team-member/${encodeURIComponent(m.id)}`}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                                                title="View details"
                                                            >
                                                                <svg
                                                                    className="w-3.5 h-3.5 text-slate-700"
                                                                    fill="none"
                                                                    stroke="currentColor"
                                                                    viewBox="0 0 24 24"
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
                                                                <span>View</span>
                                                            </Link>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </main>
            </div>

            {/* Dialog Modal Box: Add New Team Member */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
                        {/* Modal Header */}
                        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                            <div className="flex items-center gap-2.5">
                                <span className="h-8 w-8 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm">
                                    +
                                </span>
                                <div>
                                    <h3 className="text-base font-bold text-slate-900">Add New Team Member</h3>

                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsModalOpen(false)}
                                className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center text-lg font-semibold transition-colors cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Modal Form */}
                        <form onSubmit={handleAddMember} className="p-6 space-y-4">
                            {/* Full Name */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Full Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="e.g. khushi sharma"
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                                />
                            </div>

                            {/* Email ID */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Email ID *
                                </label>
                                <input
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="e.g. khushi14sharma06@gmail.com"
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                                />
                            </div>

                            {/* Password */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Password *
                                </label>
                                <div className="relative">
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        required
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="Enter password"
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-12 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400 font-mono"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-[11px] font-semibold cursor-pointer"
                                    >
                                        {showPassword ? "Hide" : "Show"}
                                    </button>
                                </div>
                            </div>

                            {/* Phone & Gender */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Phone Number
                                    </label>
                                    <input
                                        type="text"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="e.g. 7827526817"
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-800 focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Gender
                                    </label>
                                    <select
                                        value={gender}
                                        onChange={(e) => setGender(e.target.value)}
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 focus:border-slate-800 focus:outline-none cursor-pointer"
                                    >
                                        <option value="male">Male</option>
                                        <option value="female">Female</option>
                                    </select>
                                </div>
                            </div>

                            {/* Role (User Type) & Location */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        User Type (Role) *
                                    </label>
                                    <select
                                        value={role}
                                        onChange={(e) => setRole(e.target.value)}
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 focus:border-slate-800 focus:outline-none font-semibold cursor-pointer"
                                    >
                                        <option value="admin">Admin</option>
                                        <option value="viewer">Viewer</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Location
                                    </label>
                                    <input
                                        type="text"
                                        value={workLocation}
                                        onChange={(e) => setWorkLocation(e.target.value)}
                                        placeholder="e.g. Pune"
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-800 focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Permissions */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Permissions
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                                    {AVAILABLE_PERMISSIONS.map((perm) => {
                                        const checked = permissions.includes(perm);
                                        return (
                                            <label
                                                key={perm}
                                                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none"
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setPermissions((prev) => [...prev, perm]);
                                                        } else {
                                                            setPermissions((prev) => prev.filter((p) => p !== perm));
                                                        }
                                                    }}
                                                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0545F0] focus:ring-[#0545F0]"
                                                />
                                                <span>{perm}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Modal Footer */}
                            <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="rounded-xl bg-[#0B1528] hover:bg-slate-800 text-white font-bold text-xs px-5 py-2 transition-all shadow-xs disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                                >
                                    {isSubmitting ? (
                                        <>
                                            <div className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                            <span>Saving...</span>
                                        </>
                                    ) : (
                                        <>
                                            <span>Save to Database</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Popup Modal */}
            {memberToDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden p-6 text-center space-y-4">
                        <div className="h-14 w-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center text-2xl mx-auto border border-red-100">
                            🗑️
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-slate-900">
                                Are you sure you want to delete?
                            </h3>
                            <p className="text-xs text-slate-500 mt-1">
                                Aap <strong className="text-slate-800">{memberToDelete.name || memberToDelete.email}</strong> ko delete karna chahte hain? Agar aap Yes karenge to record delete ho jayega.
                            </p>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left text-xs space-y-1">
                            <div className="flex justify-between">
                                <span className="text-slate-500">Name:</span>
                                <span className="font-semibold text-slate-800">{memberToDelete.name}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-500">Email:</span>
                                <span className="font-mono text-slate-700">{memberToDelete.email}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-500">Role / Type:</span>
                                <span className="font-mono font-bold uppercase text-[#0545F0]">{memberToDelete.role}</span>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 pt-2">
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setMemberToDelete(null)}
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
        </div>
    );
}