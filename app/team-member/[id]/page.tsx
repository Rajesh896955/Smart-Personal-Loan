"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
    doc,
    getDoc,
    getDocs,
    collection,
    query,
    where,
    deleteDoc,
    updateDoc,
    Timestamp,
    type FirestoreError,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import Sidebar from "@/app/components/sidebar";
import {
    getCachedTeamMemberById,
    updateCachedTeamMember,
    removeCachedTeamMember,
    type CachedTeamMember,
} from "@/lib/dataCache";

interface MemberDetails {
    id: string;
    name: string;
    email: string;
    password?: string;
    role: string;
    phone?: string;
    teamMemberId?: string;
    workLocation?: string;
    status?: string;
    employmentType?: string;
    gender?: string;
    totalBookingsHandled?: number;
    totalVenuesManaged?: number;
    isEmailVerified?: boolean;
    emailNotificationsEnabled?: boolean;
    smsNotificationsEnabled?: boolean;
    failedLoginAttempts?: number;
    loginCount?: number;
    uid?: string;
    profileImage?: string;
    permissions?: string[];
    dateOfBirth?: string;
    joiningDate?: string;
    createdAt?: string;
    createdBy?: string;
    updatedAt?: string;
    updatedBy?: string;
}

function TeamMemberDetailContent() {
    const params = useParams();
    const router = useRouter();
    const { user, loading: authLoading } = useAuth();

    const memberId = (params?.id as string) || "";

    // Instant team member from memory cache
    const cachedMember = useMemo(() => getCachedTeamMemberById(memberId), [memberId]);
    const [member, setMember] = useState<MemberDetails | null>(
        (cachedMember as unknown as MemberDetails) || null
    );
    const [loading, setLoading] = useState<boolean>(!cachedMember);
    const [errorMsg, setErrorMsg] = useState<string>("");
    const [successMsg, setSuccessMsg] = useState<string>("");
    const [isTogglingStatus, setIsTogglingStatus] = useState<boolean>(false);

    // Delete confirmation popup state
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState<boolean>(false);
    const [isDeleting, setIsDeleting] = useState<boolean>(false);

    // Edit profile state
    const [isEditing, setIsEditing] = useState<boolean>(false);
    const [isSaving, setIsSaving] = useState<boolean>(false);
    const [editName, setEditName] = useState<string>("");
    const [editGender, setEditGender] = useState<string>("female");
    const [editEmail, setEditEmail] = useState<string>("");
    const [editPhone, setEditPhone] = useState<string>("");
    const [editRole, setEditRole] = useState<string>("Custom");
    const [editWorkLocation, setEditWorkLocation] = useState<string>("");
    const [editPermissions, setEditPermissions] = useState<string[]>([]);

    const isAdmin = user?.role === "admin";
    const isView = user?.role === "view" || user?.role === "viewer";

    const formatTimestamp = (val: unknown): string => {
        if (!val) return "—";
        if (typeof (val as { toDate?: () => Date }).toDate === "function") {
            try {
                return (val as { toDate: () => Date }).toDate().toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                });
            } catch {
                return String(val);
            }
        }
        if (val instanceof Date) {
            return val.toLocaleString("en-US", {
                dateStyle: "medium",
                timeStyle: "short",
            });
        }
        return String(val);
    };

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

    const mapMemberData = (id: string, data: Record<string, unknown>): MemberDetails => {
        return {
            id,
            name: (data.name as string) || (data.email ? String(data.email).split("@")[0] : "Unnamed"),
            email: (data.email as string) || "",
            password: (data.password as string) || "",
            role: (data.role as string) || "Custom",
            phone: extractPhone(data),
            teamMemberId: (data.teamMemberId as string) || id,
            workLocation: (data.workLocation as string) || "Punjabi Bagh",
            status: (data.status as string) || "active",
            employmentType: (data.employmentType as string) || "full_time",
            gender: (data.gender as string) || "female",
            totalBookingsHandled: Number(data.totalBookingsHandled) || 0,
            totalVenuesManaged: Number(data.totalVenuesManaged) || 0,
            isEmailVerified: Boolean(data.isEmailVerified),
            emailNotificationsEnabled: data.emailNotificationsEnabled !== false,
            smsNotificationsEnabled: data.smsNotificationsEnabled !== false,
            failedLoginAttempts: Number(data.failedLoginAttempts) || 0,
            loginCount: Number(data.loginCount) || 0,
            uid: (data.uid as string) || "",
            profileImage: (data.profileImage as string) || "",
            permissions: Array.isArray(data.permissions) && (data.permissions as string[]).length > 0
                ? (data.permissions as string[])
                : [
                    "View Live Site Traffic.",
                    "View and Add Product in Inventory.",
                    "View, Add, Edit and Delet Bundle Offers.",
                    "View Distributor Inquiries.",
                ],
            dateOfBirth: formatTimestamp(data.dateOfBirth),
            joiningDate: formatTimestamp(data.joiningDate),
            createdAt: formatTimestamp(data.createdAt),
            createdBy: (data.createdBy as string) || "admin",
            updatedAt: formatTimestamp(data.updatedAt),
            updatedBy: (data.updatedBy as string) || "admin",
        };
    };

    useEffect(() => {
        if (!memberId || authLoading || !user || (!isAdmin && !isView)) return;
        let isMounted = true;
        const cleanId = decodeURIComponent(memberId);

        const fetchPromise = cleanId.includes("@")
            ? getDocs(
                  query(
                      collection(db, "testing"),
                      where("email", "==", cleanId.toLowerCase())
                  )
              )
            : Promise.allSettled([
                  getDoc(doc(db, "testing", cleanId)),
                  getDocs(
                      query(collection(db, "testing"), where("teamMemberId", "==", cleanId))
                  ),
              ]);

        fetchPromise
            .then((result) => {
                if (!isMounted) return;
                let snap = null;
                if (Array.isArray(result)) {
                    const [directSnapRes, querySnapRes] = result;
                    if (directSnapRes.status === "fulfilled" && directSnapRes.value.exists()) {
                        snap = directSnapRes.value;
                    } else if (querySnapRes.status === "fulfilled" && !querySnapRes.value.empty) {
                        snap = querySnapRes.value.docs[0];
                    }
                } else if ("empty" in result && !result.empty) {
                    snap = result.docs[0];
                }

                if (snap && snap.exists()) {
                    const mapped = mapMemberData(snap.id, snap.data() as Record<string, unknown>);
                    setMember(mapped);
                    updateCachedTeamMember(mapped as unknown as CachedTeamMember);
                    setLoading(false);
                    return;
                }

                if (!member) {
                    setErrorMsg(`User with ID '${memberId}' nahi mila.`);
                }
                setLoading(false);
            })
            .catch((err: unknown) => {
                if (!isMounted) return;
                const error = err as FirestoreError;
                setErrorMsg(error?.message || "Failed to load team member details.");
                setLoading(false);
            });

        return () => {
            isMounted = false;
        };
    }, [memberId, authLoading, user, isAdmin, isView, member]);

    const isActiveStatus = (member?.status || "active").toLowerCase() === "active";

    // Toggle status between 'active' and 'inactive'
    const handleToggleStatus = async () => {
        if (!member || !isAdmin) return;
        const newStatus = isActiveStatus ? "inactive" : "active";
        setIsTogglingStatus(true);
        setErrorMsg("");

        try {
            await updateDoc(doc(db, "testing", member.id), {
                status: newStatus,
                updatedAt: Timestamp.now(),
            });
            setMember((prev) => (prev ? { ...prev, status: newStatus } : null));
            setSuccessMsg(`Status updated to ${newStatus.toUpperCase()}`);
            setTimeout(() => setSuccessMsg(""), 3000);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to update status in database.");
        } finally {
            setIsTogglingStatus(false);
        }
    };

    const handleConfirmDelete = async () => {
        if (!member) return;
        if (!isAdmin) {
            setErrorMsg("Permission Denied: Only Admin can delete members.");
            setIsDeleteModalOpen(false);
            return;
        }

        setIsDeleting(true);
        setErrorMsg("");

        try {
            await deleteDoc(doc(db, "testing", member.id));
            removeCachedTeamMember(member.id);
            if (member.teamMemberId) removeCachedTeamMember(member.teamMemberId);
            setSuccessMsg(`Successfully deleted '${member.name}'. Redirecting...`);
            setTimeout(() => {
                router.push("/team-member");
            }, 500);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to delete team member.");
            setIsDeleting(false);
            setIsDeleteModalOpen(false);
        }
    };

    // Edit Profile Handlers
    const handleStartEdit = () => {
        if (!member) return;
        setEditName(member.name || "");
        setEditGender((member.gender || "female").toLowerCase());
        setEditEmail(member.email || "");
        setEditPhone(member.phone || "");
        setEditRole(member.role || "Custom");
        setEditWorkLocation(member.workLocation || "Punjabi Bagh");
        setEditPermissions(
            member.permissions && member.permissions.length > 0
                ? [...member.permissions]
                : [
                    "View Live Site Traffic.",
                    "View and Add Product in Inventory.",
                    "View, Add, Edit and Delet Bundle Offers.",
                    "View Distributor Inquiries.",
                ]
        );
        setIsEditing(true);
        setErrorMsg("");
    };

    const handleCancelEdit = () => {
        setIsEditing(false);
        setErrorMsg("");
    };

    const handleToggleEditPermission = (perm: string) => {
        setEditPermissions((prev) =>
            prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
        );
    };

    const handleSaveEdit = async () => {
        if (!member) return;
        if (!editName.trim()) {
            setErrorMsg("Name cannot be empty.");
            return;
        }
        if (!editEmail.trim()) {
            setErrorMsg("Email cannot be empty.");
            return;
        }

        setIsSaving(true);
        setErrorMsg("");

        try {
            const updatePayload: Record<string, unknown> = {
                name: editName.trim(),
                gender: editGender.toLowerCase().trim(),
                email: editEmail.trim().toLowerCase(),
                phone: editPhone.trim(),
                role: editRole,
                workLocation: editWorkLocation.trim(),
                permissions: editPermissions,
                updatedAt: Timestamp.now(),
                updatedBy: user?.email || "admin",
            };

            await updateDoc(doc(db, "testing", member.id), updatePayload);

            setMember((prev) =>
                prev
                    ? {
                        ...prev,
                        name: editName.trim(),
                        gender: editGender.toLowerCase().trim(),
                        email: editEmail.trim().toLowerCase(),
                        phone: editPhone.trim(),
                        role: editRole,
                        workLocation: editWorkLocation.trim(),
                        permissions: editPermissions,
                    }
                    : null
            );

            setIsEditing(false);
            setSuccessMsg("Team member profile successfully updated!");
            setTimeout(() => setSuccessMsg(""), 3500);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to update profile in database.");
        } finally {
            setIsSaving(false);
        }
    };

    if ((authLoading || loading) && !member) {
        return (
            <div className="min-h-screen flex bg-[#F8F9FA] text-slate-900 font-sans">
                <Sidebar />
                <div className="flex-1 flex flex-col min-w-0">
                    <main className="p-6 sm:p-10 space-y-6 flex-1 w-full max-w-[1300px] animate-pulse">
                        <div className="h-9 w-44 bg-slate-200 rounded-lg"></div>
                        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
                            <div className="flex items-center gap-4">
                                <div className="h-16 w-16 rounded-full bg-slate-200"></div>
                                <div className="space-y-2">
                                    <div className="h-6 w-48 bg-slate-200 rounded"></div>
                                    <div className="h-4 w-32 bg-slate-100 rounded"></div>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
                                <div className="h-24 bg-slate-100 rounded-xl"></div>
                                <div className="h-24 bg-slate-100 rounded-xl"></div>
                                <div className="h-24 bg-slate-100 rounded-xl"></div>
                            </div>
                        </div>
                    </main>
                </div>
            </div>
        );
    }

    if (!user || (!isAdmin && !isView)) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center text-slate-900">
                <div className="max-w-md space-y-4 rounded-2xl bg-white p-8 sm:p-10 border border-slate-200 shadow-xl">
                    <div className="text-4xl">🚫</div>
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

    const defaultPermissions = [
        "View Live Site Traffic.",
        "View and Add Product in Inventory.",
        "View, Add, Edit and Delet Bundle Offers.",
        "View Distributor Inquiries.",
    ];

    const displayPermissions =
        member?.permissions && member.permissions.length > 0
            ? member.permissions
            : defaultPermissions;

    return (
        <div className="min-h-screen flex bg-[#F8F9FA] text-slate-900 font-sans">
            {/* Reusable Sidebar */}
            <Sidebar />

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col min-w-0">
                <main className="p-6 sm:p-10 space-y-6 flex-1 w-full max-w-[1300px]">
                    {/* Top Back Button matching screenshot */}
                    <div>
                        <Link
                            href="/team-member"
                            className="inline-flex items-center gap-2 bg-[#0B1528] hover:bg-slate-800 text-white font-semibold text-xs sm:text-sm px-4 py-2.5 rounded-lg transition-colors cursor-pointer shadow-2xs"
                        >
                            <span className="text-sm font-bold leading-none">‹</span>
                            <span>Back to Team Members List</span>
                        </Link>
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

                    {loading ? (
                        <div className="rounded-2xl bg-white border border-slate-200 p-16 text-center text-slate-500">
                            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0B1528] border-t-transparent mx-auto mb-3" />
                            <p className="text-xs font-medium">Loading profile details...</p>
                        </div>
                    ) : !member ? (
                        <div className="rounded-2xl bg-white border border-slate-200 p-16 text-center text-slate-500 space-y-4">
                            <div className="text-4xl">🔍</div>
                            <h3 className="text-base font-bold text-slate-800">Team Member Not Found</h3>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto">
                                Yeh user database collection <code className="font-mono text-[#0545F0]">testing</code> me maujood nahi hai ya delete ho chuka hai.
                            </p>
                            <Link
                                href="/team-member"
                                className="inline-block px-4 py-2 rounded-xl bg-[#0B1528] hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                            >
                                Back to Team Members
                            </Link>
                        </div>
                    ) : (
                        /* Main Card matching the screenshot */
                        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 sm:p-10 shadow-2xs space-y-8">
                            {/* Card Header: Title, Edit Badge &  Status Toggle */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                                        Team Member Profile
                                    </h1>
                                    {isEditing && (
                                        <span className="px-3 py-1 rounded-full bg-blue-50 text-[#0545F0] text-xs font-bold border border-blue-200 shadow-2xs flex items-center gap-1.5 animate-pulse">
                                            <span className="h-1.5 w-1.5 rounded-full bg-[#0545F0]" />
                                            <span>Editing Mode</span>
                                        </span>
                                    )}
                                </div>

                                {/*Status Toggle */}
                                <div className="flex items-center gap-3">
                                    <span className="text-sm font-bold text-slate-800">
                                        Status
                                    </span>

                                    {/* Toggle Switch */}
                                    <button
                                        type="button"
                                        disabled={!isAdmin || isTogglingStatus}
                                        onClick={handleToggleStatus}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed ${isActiveStatus ? "bg-[#0B1528]" : "bg-slate-300"
                                            }`}
                                        title={isAdmin ? "Click to toggle active/inactive" : "Status (Admin only)"}
                                    >
                                        <span
                                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${isActiveStatus ? "translate-x-6" : "translate-x-1"
                                                }`}
                                        />
                                    </button>

                                    {/* Status Text */}
                                    <span
                                        className={`text-sm font-extrabold tracking-wide ${isActiveStatus ? "text-emerald-600" : "text-red-500"
                                            }`}
                                    >
                                        {isActiveStatus ? "ACTIVE" : "INACTIVE"}
                                    </span>
                                </div>
                            </div>

                            {/* Profile Information Form Grid */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-6">
                                {/* Left Column: Name, Gender, Email, Phone */}
                                <div className="space-y-6">
                                    {/* Name */}
                                    <div>
                                        <label className="block text-base sm:text-base font-bold text-slate-800 mb-1.5">
                                            Name {isEditing && <span className="text-red-500">*</span>}
                                        </label>
                                        {isEditing ? (
                                            <input
                                                type="text"
                                                value={editName}
                                                onChange={(e) => setEditName(e.target.value)}
                                                className="w-full rounded-lg border-2 border-blue-400 bg-white px-4 py-3 sm:py-2.5 text-lg sm:text-base text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-blue-100 shadow-2xs tracking-wide"
                                                placeholder="Enter full name"
                                            />
                                        ) : (
                                            <input
                                                type="text"
                                                readOnly
                                                value={member.name || "—"}
                                                className="w-full rounded-lg border border-slate-200 bg-[#FAFAFA] px-4 py-3 sm:py-2.5 text-lg sm:text-base text-slate-900 font-bold focus:outline-none cursor-default shadow-2xs tracking-wide"
                                            />
                                        )}
                                    </div>

                                    {/* Gender */}
                                    <div>
                                        <label className="block text-sm sm:text-sm font-semibold text-slate-700 mb-1.5">
                                            Gender
                                        </label>
                                        {isEditing ? (
                                            <select
                                                value={editGender}
                                                onChange={(e) => setEditGender(e.target.value)}
                                                className="w-full rounded-lg border-2 border-blue-400 bg-white px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 cursor-pointer capitalize font-normal"
                                            >
                                                <option value="male">Male</option>
                                                <option value="female">Female</option>
                                                <option value="other">Other</option>
                                            </select>
                                        ) : (
                                            <input
                                                type="text"
                                                readOnly
                                                value={member.gender || "female"}
                                                className="w-full rounded-lg border border-slate-200 bg-[#FAFAFA] px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none cursor-default capitalize font-normal"
                                            />
                                        )}
                                    </div>

                                    {/* Email */}
                                    <div>
                                        <label className="block text-sm sm:text-sm font-semibold text-slate-700 mb-1.5">
                                            Email {isEditing && <span className="text-red-500">*</span>}
                                        </label>
                                        {isEditing ? (
                                            <input
                                                type="email"
                                                value={editEmail}
                                                onChange={(e) => setEditEmail(e.target.value)}
                                                className="w-full rounded-lg border-2 border-blue-400 bg-white px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 font-normal"
                                                placeholder="Enter email address"
                                            />
                                        ) : (
                                            <input
                                                type="text"
                                                readOnly
                                                value={member.email || "—"}
                                                className="w-full rounded-lg border border-slate-200 bg-[#FAFAFA] px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none cursor-default font-normal"
                                            />
                                        )}
                                    </div>

                                    {/* Phone */}
                                    <div>
                                        <label className="block text-sm sm:text-sm font-semibold text-slate-700 mb-1.5">
                                            Phone
                                        </label>
                                        {isEditing ? (
                                            <input
                                                type="text"
                                                value={editPhone}
                                                onChange={(e) => setEditPhone(e.target.value)}
                                                className="w-full rounded-lg border-2 border-blue-400 bg-white px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 font-normal font-mono"
                                                placeholder="Enter phone number"
                                            />
                                        ) : (
                                            <input
                                                type="text"
                                                readOnly
                                                value={member.phone || "—"}
                                                className="w-full rounded-lg border border-slate-200 bg-[#FAFAFA] px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none cursor-default font-normal font-mono"
                                            />
                                        )}
                                    </div>
                                </div>

                                {/* Right Column: Profile Image, User Type, Address */}
                                <div className="space-y-6">
                                    {/* Profile Image */}
                                    <div>
                                        <label className="block text-sm sm:text-sm font-semibold text-slate-700 mb-2">
                                            Profile Image
                                        </label>
                                        <div className="h-24 w-24 rounded-full border-2 border-blue-200 bg-white shadow-2xs flex items-center justify-center p-2">
                                            {member.profileImage ? (
                                                <img
                                                    src={member.profileImage}
                                                    alt={member.name}
                                                    className="h-full w-full rounded-full object-cover"
                                                />
                                            ) : (
                                                <div className="font-mono font-extrabold text-slate-800 text-xl tracking-wider">
                                                    MI
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* User Type */}
                                    <div>
                                        <label className="block text-sm sm:text-sm font-semibold text-slate-700 mb-1.5">
                                            User Type
                                        </label>
                                        {isEditing ? (
                                            <select
                                                value={editRole}
                                                onChange={(e) => setEditRole(e.target.value)}
                                                className="w-full rounded-lg border-2 border-blue-400 bg-white px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 cursor-pointer capitalize font-normal"
                                            >
                                                <option value="admin">Admin</option>
                                                <option value="viewer">Viewer</option>
                                            </select>
                                        ) : (
                                            <input
                                                type="text"
                                                readOnly
                                                value={member.role || "Custom"}
                                                className="w-full rounded-lg border border-slate-200 bg-[#FAFAFA] px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none cursor-default capitalize font-normal"
                                            />
                                        )}
                                    </div>

                                    {/* Address */}
                                    <div>
                                        <label className="block text-sm sm:text-sm font-semibold text-slate-700 mb-1.5">
                                            Address
                                        </label>
                                        {isEditing ? (
                                            <input
                                                type="text"
                                                value={editWorkLocation}
                                                onChange={(e) => setEditWorkLocation(e.target.value)}
                                                className="w-full rounded-lg border-2 border-blue-400 bg-white px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 font-normal"
                                                placeholder="Enter address/location"
                                            />
                                        ) : (
                                            <input
                                                type="text"
                                                readOnly
                                                value={member.workLocation || "Punjabi Bagh"}
                                                className="w-full rounded-lg border border-slate-200 bg-[#FAFAFA] px-4 py-3 sm:py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none cursor-default font-normal"
                                            />
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Access Permissions Section matching screenshot */}
                            <div className="pt-6 border-t border-slate-100">
                                <div className="flex items-center justify-between mb-1">
                                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                                        Access Permissions
                                    </h2>
                                    {isEditing && (
                                        <span className="text-xs sm:text-sm text-blue-600 font-medium">
                                            Click card to enable/disable
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs sm:text-sm text-slate-500 mb-4">
                                    List of actions this user is authorized to perform.
                                </p>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {(isEditing ? defaultPermissions : displayPermissions).map((perm, idx) => {
                                        const isGranted = isEditing
                                            ? editPermissions.includes(perm)
                                            : true;
                                        return (
                                            <div
                                                key={idx}
                                                onClick={() => isEditing && handleToggleEditPermission(perm)}
                                                className={`rounded-xl p-3.5 flex items-center gap-3 transition-all ${isEditing ? "cursor-pointer select-none hover:shadow-xs" : ""
                                                    } ${isGranted
                                                        ? "bg-[#F0FDF4] border border-[#DCFCE7]"
                                                        : "bg-slate-50 border border-slate-200 opacity-50"
                                                    }`}
                                            >
                                                <div
                                                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${isGranted
                                                        ? "bg-emerald-600 text-white"
                                                        : "border border-slate-300 bg-white"
                                                        }`}
                                                >
                                                    {isGranted && (
                                                        <svg
                                                            className="w-3.5 h-3.5"
                                                            fill="none"
                                                            stroke="currentColor"
                                                            viewBox="0 0 24 24"
                                                        >
                                                            <path
                                                                strokeLinecap="round"
                                                                strokeLinejoin="round"
                                                                strokeWidth={3}
                                                                d="M5 13l4 4L19 7"
                                                            />
                                                        </svg>
                                                    )}
                                                </div>
                                                <span
                                                    className={`text-xs sm:text-sm font-semibold ${isGranted ? "text-emerald-950" : "text-slate-500"
                                                        }`}
                                                >
                                                    {perm}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Bottom Action Controls: Edit Button on the left side of Delete User */}
                            {isAdmin && (
                                <div className="pt-6 border-t border-slate-100 flex items-center justify-end gap-3 flex-wrap">
                                    {!isEditing ? (
                                        <>
                                            {/* Edit Button (Left side of Delete User) */}
                                            <button
                                                type="button"
                                                onClick={handleStartEdit}
                                                className="flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-lg bg-[#0B1528] hover:bg-slate-800 text-white text-xs sm:text-sm font-bold shadow-2xs transition-colors cursor-pointer"
                                            >
                                                <svg
                                                    className="w-3.5 h-3.5"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    viewBox="0 0 24 24"
                                                >
                                                    <path
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        strokeWidth={2}
                                                        d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                                                    />
                                                </svg>
                                                <span>Edit</span>
                                            </button>

                                            {/* Delete User Button (Right side) */}
                                            <button
                                                type="button"
                                                onClick={() => setIsDeleteModalOpen(true)}
                                                className="flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs sm:text-sm font-semibold shadow-2xs transition-colors cursor-pointer"
                                            >
                                                <svg
                                                    className="w-3.5 h-3.5"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    viewBox="0 0 24 24"
                                                >
                                                    <path
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        strokeWidth={2}
                                                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                                    />
                                                </svg>
                                                <span>Delete </span>
                                            </button>
                                        </>
                                    ) : (
                                        <>
                                            {/* Cancel Button */}
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={handleCancelEdit}
                                                className="px-4 sm:px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                Cancel
                                            </button>

                                            {/* Save Button */}
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={handleSaveEdit}
                                                className="flex items-center gap-2 px-5 sm:px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {isSaving ? (
                                                    <>
                                                        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                                        <span>Saving...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <svg
                                                            className="w-3.5 h-3.5"
                                                            fill="none"
                                                            stroke="currentColor"
                                                            viewBox="0 0 24 24"
                                                        >
                                                            <path
                                                                strokeLinecap="round"
                                                                strokeLinejoin="round"
                                                                strokeWidth={2.5}
                                                                d="M5 13l4 4L19 7"
                                                            />
                                                        </svg>
                                                        <span>Save </span>
                                                    </>
                                                )}
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </main>
            </div>

            {/* Delete Confirmation Popup Modal */}
            {isDeleteModalOpen && member && (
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
                                Aap <strong className="text-slate-800">{member.name || member.email}</strong> ko delete karna chahte hain? Agar aap Yes karenge to record database se permanently delete ho jayega.
                            </p>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left text-xs space-y-1">
                            <div className="flex justify-between">
                                <span className="text-slate-500">Name:</span>
                                <span className="font-semibold text-slate-800">{member.name}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-500">Email:</span>
                                <span className="font-mono text-slate-700">{member.email}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-500">User Type:</span>
                                <span className="font-mono font-bold uppercase text-[#0545F0]">{member.role}</span>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 pt-2">
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setIsDeleteModalOpen(false)}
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

export default function TeamMemberDetailPage() {
    return (
        <React.Suspense
            fallback={
                <div className="flex min-h-screen items-center justify-center bg-white text-slate-500">
                    <div className="flex items-center gap-3">
                        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0B1528] border-t-transparent" />
                        <span className="text-xs font-medium">Loading profile...</span>
                    </div>
                </div>
            }
        >
            <TeamMemberDetailContent />
        </React.Suspense>
    );
}