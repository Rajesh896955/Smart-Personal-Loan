"use client";

import React, { useState, useEffect, useCallback, useMemo, Suspense } from "react";
import Link from "next/link";
import {
    collection,
    getDocs,
    doc,
    setDoc,
    deleteDoc,
    writeBatch,
    Timestamp,
    type FirestoreError,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import Sidebar from "@/app/components/sidebar";
import {
    calculateLoan,
    formatINR,
    type LoanScheduleItem,
    type RepaymentType,
    type InterestPeriod,
    type CalculationMethod,
} from "@/utils/loanCalculator";
import {
    getCachedClients,
    setCachedClients,
    removeCachedClient,
    type CachedClient,
} from "@/lib/dataCache";

export interface ClientPersonalInfo {
    fullName: string;
    mobileNumber: string;
    email: string;
    dateOfBirth: string;
    gender: string;
    occupation: string;
    profileImage: string;
}

export interface ClientAddress {
    street: string;
    city: string;
    state: string;
    pinCode: string;
    country: string;
}

export interface ClientRecord {
    id: string;
    clientId: string;
    personalInfo: ClientPersonalInfo;
    address: ClientAddress;
    loanAmount: number;
    interestRate: number;
    interestType: string;
    interestPeriod?: InterestPeriod;
    repaymentType?: RepaymentType;
    calculationMethod: string;
    loanDuration: number;
    startDate: string;
    paymentDueDate?: string;
    notes?: string;
    monthlyEMI: number;
    monthlyInterest: number;
    totalInterest: number;
    totalAmountPayable: number;
    remainingBalance: number;
    outstandingPrincipal?: number;
    principalPaid?: number;
    interestPaid?: number;
    status: "active" | "completed" | "closed" | "overdue";
    createdAt?: unknown;
    createdBy?: string;
}

function ClientManagementContent() {
    const { user, loading: authLoading } = useAuth();

    // Client records list with instant cache retrieval
    const initialClients = useMemo(() => getCachedClients() || [], []);
    const [clients, setClients] = useState<ClientRecord[]>(initialClients as unknown as ClientRecord[]);
    const [loadingClients, setLoadingClients] = useState<boolean>(initialClients.length === 0);
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [filterGender, setFilterGender] = useState<string>("all");

    // Modal state for "+ Add New Client" dialog box
    const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
    const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

    // Modal state for "View Client Details"
    const [selectedClient, setSelectedClient] = useState<ClientRecord | null>(null);

    // Modal state for Delete confirmation
    const [clientToDelete, setClientToDelete] = useState<ClientRecord | null>(null);
    const [isDeleting, setIsDeleting] = useState<boolean>(false);

    // Feedback messages
    const [errorMsg, setErrorMsg] = useState<string>("");
    const [successMsg, setSuccessMsg] = useState<string>("");

    // Form Fields - personalInfo (initialized empty for new client creation)
    const [fullName, setFullName] = useState<string>("");
    const [mobileNumber, setMobileNumber] = useState<string>("");
    const [email, setEmail] = useState<string>("");
    const [dateOfBirth, setDateOfBirth] = useState<string>("");
    const [gender, setGender] = useState<string>("male");
    const [occupation, setOccupation] = useState<string>("");
    const [profileImage, setProfileImage] = useState<string>("");

    // Form Fields - address
    const [street, setStreet] = useState<string>("");
    const [city, setCity] = useState<string>("");
    const [state, setState] = useState<string>("");
    const [pinCode, setPinCode] = useState<string>("");
    const [country, setCountry] = useState<string>("India");

    // Form Fields - Loan Details
    const [loanAmount, setLoanAmount] = useState<number>(0);
    const [repaymentType, setRepaymentType] = useState<RepaymentType | null>(null);
    const [interestPeriod, setInterestPeriod] = useState<InterestPeriod>("monthly");
    const [calculationMethod, setCalculationMethod] = useState<CalculationMethod>("reducing_balance");
    const [interestRate, setInterestRate] = useState<number>(0);
    const [loanDuration, setLoanDuration] = useState<number>(0);
    const [startDate, setStartDate] = useState<string>(() => {
        if (typeof window !== "undefined") {
            return new Date().toISOString().split("T")[0];
        }
        return "";
    });
    const [paymentDueDate, setPaymentDueDate] = useState<string>("");
    const [notes, setNotes] = useState<string>("");

    // Reset all form inputs to empty
    const resetForm = () => {
        setFullName("");
        setMobileNumber("");
        setEmail("");
        setDateOfBirth("");
        setGender("male");
        setOccupation("");
        setProfileImage("");
        setStreet("");
        setCity("");
        setState("");
        setPinCode("");
        setCountry("India");
        setLoanAmount(0);
        setRepaymentType(null);
        setInterestPeriod("monthly");
        setCalculationMethod("reducing_balance");
        setInterestRate(0);
        setLoanDuration(0);
        setStartDate(new Date().toISOString().split("T")[0]);
        setPaymentDueDate("");
        setNotes("");
        setErrorMsg("");
        setCurrentStep(1);
    };

    const isAdmin = user?.role === "admin";
    const isViewer = user?.role === "view" || user?.role === "viewer";

    // Live Automated Calculation (Option 1: EMI Loan or Option 2: Monthly Interest Loan)
    const calculation = useMemo(() => {
        return calculateLoan({
            amount: loanAmount,
            interestRate: Number(interestRate) || 0,
            interestPeriod,
            repaymentType: repaymentType || "emi",
            calculationMethod,
            months: loanDuration,
            startDate: startDate || undefined,
            paymentDueDate: paymentDueDate || undefined,
        });
    }, [loanAmount, interestRate, interestPeriod, repaymentType, calculationMethod, loanDuration, startDate, paymentDueDate]);

    // Map Document from Firestore (supports both nested and flat schemas)
    const mapClientDoc = (docId: string, data: Record<string, unknown>): ClientRecord => {
        const rawPersonal = (data.personalInfo as Record<string, unknown>) || {};
        const rawAddress = (data.address as Record<string, unknown>) || {};

        const pInfo: ClientPersonalInfo = {
            fullName:
                (rawPersonal.fullName as string) ||
                (data.customerName as string) ||
                (data.name as string) ||
                "Unnamed Client",
            mobileNumber:
                (rawPersonal.mobileNumber as string) ||
                (data.customerPhone as string) ||
                (data.phone as string) ||
                "—",
            email:
                (rawPersonal.email as string) ||
                (data.customerEmail as string) ||
                (data.email as string) ||
                "",
            dateOfBirth: (rawPersonal.dateOfBirth as string) || (data.dateOfBirth as string) || "",
            gender: (rawPersonal.gender as string) || (data.gender as string) || "male",
            occupation: (rawPersonal.occupation as string) || (data.occupation as string) || "business",
            profileImage: (rawPersonal.profileImage as string) || (data.profileImage as string) || "",
        };

        const addr: ClientAddress = {
            street: (rawAddress.street as string) || (data.street as string) || "",
            city: (rawAddress.city as string) || (data.city as string) || "Pune",
            state: (rawAddress.state as string) || (data.state as string) || "Maharashtra",
            pinCode: (rawAddress.pinCode as string) || (data.pinCode as string) || "",
            country: (rawAddress.country as string) || (data.country as string) || "India",
        };

        const principal = Number(data.loanAmount || data.principalAmount) || 0;
        const rate = Number(data.interestRate) || 0;
        const duration = Number(data.loanDuration || data.durationMonths) || 6;
        const emi = Number(data.monthlyEMI) || 0;
        const monthlyInt =
            Number(data.monthlyInterest) ||
            Number(((principal * rate) / 100).toFixed(2));
        const totalInt = Number(data.totalInterest) || 0;
        const totalPayable =
            Number(data.totalAmountPayable || data.totalRepayment) ||
            principal + totalInt;
        const remaining =
            Number(data.remainingBalance) || totalPayable;
        const repType = (data.repaymentType as RepaymentType) || "emi";
        const intPeriod = (data.interestPeriod as InterestPeriod) || "monthly";
        const calcMethod = (data.calculationMethod as string) || (repType === "monthly_interest" ? "fixed_monthly" : "reducing_balance");
        const outstandingPrincipal = Number(data.outstandingPrincipal ?? principal);
        const principalPaid = Number(data.principalPaid || 0);
        const interestPaid = Number(data.interestPaid || 0);
        const pDueDate = (data.paymentDueDate as string) || "";
        const clientNotes = (data.notes as string) || "";

        return {
            id: docId,
            clientId: (data.clientId as string) || (data.loanId as string) || docId,
            personalInfo: pInfo,
            address: addr,
            loanAmount: principal,
            interestRate: rate,
            interestType: (data.interestType as string) || "monthly",
            interestPeriod: intPeriod,
            repaymentType: repType,
            calculationMethod: calcMethod,
            loanDuration: duration,
            startDate: (data.startDate as string) || "—",
            paymentDueDate: pDueDate,
            notes: clientNotes,
            monthlyEMI: emi,
            monthlyInterest: monthlyInt,
            totalInterest: totalInt,
            totalAmountPayable: totalPayable,
            remainingBalance: remaining,
            outstandingPrincipal: outstandingPrincipal,
            principalPaid: principalPaid,
            interestPaid: interestPaid,
            status: (data.status as "active" | "completed" | "closed" | "overdue") || "active",
            createdAt: data.createdAt,
            createdBy: (data.createdBy as string) || "admin",
        };
    };

    // Fetch clients from Firestore collection 'clients' with fast in-memory sorting
    const fetchClients = useCallback(async () => {
        try {
            const snap = await getDocs(collection(db, "clients"));
            setErrorMsg("");
            const list: ClientRecord[] = [];
            snap.forEach((d) => {
                list.push(mapClientDoc(d.id, d.data()));
            });
            // Fast in-memory date sorting (0ms overhead, avoids index error)
            list.sort((a, b) => {
                const getMillis = (val: unknown) => {
                    if (!val) return 0;
                    if (typeof (val as { toMillis?: () => number }).toMillis === "function") {
                        return (val as { toMillis: () => number }).toMillis();
                    }
                    if (val instanceof Date) return val.getTime();
                    const parsed = new Date(String(val)).getTime();
                    return isNaN(parsed) ? 0 : parsed;
                };
                return getMillis(b.createdAt) - getMillis(a.createdAt);
            });
            setClients(list);
            setCachedClients(list as unknown as CachedClient[]);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to load clients from Firestore.");
        } finally {
            setLoadingClients(false);
        }
    }, []);

    useEffect(() => {
        let isMounted = true;
        if (!authLoading && user) {
            getDocs(collection(db, "clients"))
                .then((snap) => {
                    if (!isMounted) return;
                    const list: ClientRecord[] = [];
                    snap.forEach((d) => {
                        list.push(mapClientDoc(d.id, d.data()));
                    });
                    list.sort((a, b) => {
                        const getMillis = (val: unknown) => {
                            if (!val) return 0;
                            if (typeof (val as { toMillis?: () => number }).toMillis === "function") {
                                return (val as { toMillis: () => number }).toMillis();
                            }
                            if (val instanceof Date) return val.getTime();
                            const parsed = new Date(String(val)).getTime();
                            return isNaN(parsed) ? 0 : parsed;
                        };
                        return getMillis(b.createdAt) - getMillis(a.createdAt);
                    });
                    setClients(list);
                    setCachedClients(list as unknown as CachedClient[]);
                    setLoadingClients(false);
                })
                .catch((err: unknown) => {
                    if (!isMounted) return;
                    const error = err as FirestoreError;
                    setErrorMsg(error?.message || "Failed to load clients from Firestore.");
                    setLoadingClients(false);
                });
        }
        return () => {
            isMounted = false;
        };
    }, [authLoading, user]);

    // Handle Add New Client Submit
    const handleAddClient = async (e: React.FormEvent) => {
        e.preventDefault();
        if (currentStep !== 4) {
            return;
        }
        if (!isAdmin) {
            setErrorMsg("Permission Denied: Only Admin can add new clients.");
            return;
        }

        if (!fullName.trim() || !mobileNumber.trim()) {
            setErrorMsg("Please fill in Full Name and Mobile Number.");
            return;
        }

        if (!loanAmount || loanAmount <= 0) {
            setErrorMsg("Please enter a valid Loan Amount.");
            return;
        }

        if (!repaymentType) {
            setErrorMsg("Please select Option 1 (EMI Loan) or Option 2 (Monthly Interest).");
            return;
        }

        if (!calculation) {
            setErrorMsg("Unable to calculate EMI. Please check loan parameters.");
            return;
        }

        setIsSubmitting(true);
        setErrorMsg("");
        setSuccessMsg("");

        try {
            const clientDocRef = doc(collection(db, "clients"));
            const generatedClientId = clientDocRef.id;
            const now = Timestamp.now();

            // Exact data structure for Firestore
            const clientPayload = {
                clientId: generatedClientId,
                userId: generatedClientId,
                personalInfo: {
                    fullName: fullName.trim(),
                    mobileNumber: mobileNumber.trim(),
                    email: email.trim().toLowerCase(),
                    dateOfBirth: dateOfBirth,
                    gender: gender,
                    occupation: occupation,
                    profileImage: profileImage.trim(),
                },
                address: {
                    street: street.trim(),
                    city: city.trim(),
                    state: state.trim(),
                    pinCode: pinCode.trim(),
                    country: country.trim() || "India",
                },
                // Loan Fields
                loanAmount: Number(calculation.principalAmount),
                interestRate: Number(calculation.interestRate),
                interestPeriod: calculation.interestPeriod,
                interestType: calculation.interestPeriod,
                repaymentType: calculation.repaymentType,
                calculationMethod: calculation.calculationMethod,
                loanDuration: Number(calculation.durationMonths),
                durationMonths: Number(calculation.durationMonths),
                startDate: startDate || new Date().toISOString().split("T")[0],
                paymentDueDate: paymentDueDate || "",
                notes: notes.trim(),
                // Real-time Calculated Fields
                monthlyEMI: Number(calculation.monthlyEMI),
                monthlyInterest: Number(calculation.monthlyInterest),
                totalInterest: Number(calculation.totalInterest),
                totalAmountPayable: Number(calculation.totalAmountPayable),
                remainingBalance: Number(calculation.remainingBalance),
                outstandingPrincipal: Number(calculation.outstandingPrincipal),
                principalPaid: 0,
                interestPaid: 0,
                // Metadata
                status: "active",
                createdAt: now,
                createdBy: user?.email || "admin",
            };

            // Save to Firestore 'clients' collection with Firebase auto-generated document ID
            await setDoc(clientDocRef, clientPayload);

            // Also save schedule into 'loan_payments' collection
            const batch = writeBatch(db);
            calculation.schedule.forEach((item: LoanScheduleItem) => {
                const paymentDocRef = doc(collection(db, "loan_payments"));
                batch.set(paymentDocRef, {
                    paymentId: paymentDocRef.id,
                    clientId: generatedClientId,
                    userId: generatedClientId,
                    customerName: fullName.trim(),
                    installmentNumber: item.month,
                    dueDate: item.dueDate || "",
                    openingBalance: item.openingBalance,
                    principalAmount: item.principal,
                    interestAmount: item.interest,
                    installmentAmount: item.emi,
                    remainingBalance: item.remainingBalance,
                    paymentType: item.type || (calculation.repaymentType === "monthly_interest" ? "interest_only" : "installment"),
                    notes: item.notes || "",
                    paidAmount: 0,
                    status: "pending",
                    createdAt: now,
                });
            });
            await batch.commit();

            setSuccessMsg(
                calculation.repaymentType === "monthly_interest"
                    ? `Client '${fullName}' (ID: ${generatedClientId}) added! Monthly Interest Loan: ${formatINR(calculation.monthlyInterest)}/mo (Principal: ${formatINR(calculation.principalAmount)})`
                    : `Client '${fullName}' (ID: ${generatedClientId}) added! Monthly EMI: ${formatINR(calculation.monthlyEMI)}/mo`
            );

            // Reset modal & reload
            resetForm();
            setIsAddModalOpen(false);
            await fetchClients();
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to save client to Firestore database.");
        } finally {
            setIsSubmitting(false);
        }
    };

    // Handle Delete Client Confirmation
    const handleConfirmDelete = async () => {
        if (!clientToDelete) return;
        if (!isAdmin) {
            setErrorMsg("Permission Denied: Only Admin can delete clients.");
            setClientToDelete(null);
            return;
        }

        setIsDeleting(true);
        setErrorMsg("");
        setSuccessMsg("");

        try {
            await deleteDoc(doc(db, "clients", clientToDelete.id));
            setSuccessMsg(`Successfully deleted client '${clientToDelete.personalInfo.fullName}'.`);
            removeCachedClient(clientToDelete.id);
            setClients((prev) => prev.filter((c) => c.id !== clientToDelete.id));
            setClientToDelete(null);
            if (selectedClient?.id === clientToDelete.id) {
                setSelectedClient(null);
            }
        } catch (err: unknown) {
            const error = err as FirestoreError;
            setErrorMsg(error?.message || "Failed to delete client from database.");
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

    if (!user || (!isAdmin && !isViewer)) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center text-slate-900">
                <div className="max-w-md space-y-4 rounded-2xl bg-white p-8 border border-slate-200 shadow-xl">
                    <div className="text-4xl">🚫</div>
                    <h1 className="text-2xl font-bold text-red-600">Access Restricted</h1>
                    <p className="text-sm text-slate-600">
                        Aapko is page ka access nahi hai. Sirf authorized admin ya viewer accounts hi client data dekh sakte hain.
                    </p>
                    <div className="pt-2">
                        <Link
                            href="/login"
                            className="inline-block rounded-xl bg-[#0545F0] hover:bg-blue-700 px-6 py-2.5 text-xs font-bold text-white transition-colors"
                        >
                            Go to Login Page
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    const filteredClients = clients.filter((c) => {
        const q = searchQuery.trim().toLowerCase();
        const matchesQuery =
            !q ||
            c.personalInfo.fullName.toLowerCase().includes(q) ||
            c.personalInfo.mobileNumber.toLowerCase().includes(q) ||
            c.personalInfo.email.toLowerCase().includes(q) ||
            c.clientId.toLowerCase().includes(q) ||
            c.address.city.toLowerCase().includes(q);

        const matchesGender = filterGender === "all" || c.personalInfo.gender.toLowerCase() === filterGender.toLowerCase();

        return matchesQuery && matchesGender;
    });

    return (
        <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
            {/* Sidebar Navigation */}
            <Sidebar />

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col min-w-0">
                <main className="px-6 sm:px-10 pt-3 sm:pt-4 pb-6 sm:pb-10 space-y-6 flex-1 w-full max-w-[1600px] mx-auto">
                    {/* Top Breadcrumb */}
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                        <svg className="w-4 h-4 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <rect x="3" y="3" width="18" height="18" rx="2" strokeWidth="2" />
                            <path d="M9 3v18" strokeWidth="2" />
                        </svg>
                        <span>Client Management</span>
                        <span>/</span>
                        <span className="text-slate-900 font-bold">Clients</span>
                    </div>

                    {/* Page Heading & Action Button */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
                                Clients
                            </h1>
                            <p className="text-xs sm:text-sm text-slate-500 mt-1">
                                Complete client portfolio with personal info, addresses, and monthly reducing balance loan calculations.
                            </p>
                        </div>

                        {/* + Add New Client Button */}
                        {isAdmin && (
                            <button
                                type="button"
                                onClick={() => {
                                    resetForm();
                                    setIsAddModalOpen(true);
                                }}
                                className="flex items-center gap-2 bg-[#0B1528] hover:bg-slate-800 text-white font-bold text-xs sm:text-sm px-5 py-2.5 rounded-xl transition-all shadow-xs cursor-pointer shrink-0 self-start sm:self-auto"
                            >
                                <span className="text-lg font-light leading-none">+</span>
                                <span>Add New Client</span>
                            </button>
                        )}
                    </div>

                    {/* Notification Alerts */}
                    {errorMsg && (
                        <div className="rounded-xl bg-red-50 p-4 border border-red-200 text-xs text-red-800 flex items-start gap-3">
                            <span className="text-base">⚠️</span>
                            <div>
                                <div className="font-bold">Error</div>
                                <div>{errorMsg}</div>
                            </div>
                        </div>
                    )}

                    {/* Search and Filters Toolbar */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1">
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search client by name, mobile, email, or city..."
                                className="w-72 sm:w-80 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 focus:ring-1 focus:ring-slate-300 transition-all shadow-2xs"
                            />

                        </div>

                        <div className="flex items-center gap-4 flex-wrap">
                            <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                                <span>Gender:</span>
                                <select
                                    value={filterGender}
                                    onChange={(e) => setFilterGender(e.target.value)}
                                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none cursor-pointer shadow-2xs"
                                >
                                    <option value="all">All Genders</option>
                                    <option value="male">Male</option>
                                    <option value="female">Female</option>
                                </select>
                            </div>

                            <div className="text-xs text-slate-500 font-mono">
                                Total Clients: <strong>{clients.length}</strong>
                            </div>
                        </div>
                    </div>

                    {/* Clients Table */}
                    <div className="rounded-xl bg-white border border-slate-200 shadow-2xs overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-500 font-bold text-xs tracking-wider">
                                    <tr>
                                        <th className="py-4 px-6 whitespace-nowrap">#</th>
                                        <th className="py-4 px-6 whitespace-nowrap">Full Name</th>
                                        <th className="py-4 px-6 whitespace-nowrap">Mobile</th>
                                        <th className="py-4 px-6 whitespace-nowrap">City / Address</th>
                                        <th className="py-4 px-6 whitespace-nowrap">Loan Amount</th>
                                        <th className="py-4 px-6 whitespace-nowrap">Status</th>
                                        <th className="py-4 px-6 text-right whitespace-nowrap">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 text-slate-700">
                                    {loadingClients ? (
                                        [1, 2, 3, 4, 5].map((i) => (
                                            <tr key={i} className="animate-pulse">
                                                <td className="py-4 px-6"><div className="h-4 w-6 bg-slate-200 rounded"></div></td>
                                                <td className="py-4 px-6">
                                                    <div className="h-4 w-28 bg-slate-200 rounded mb-1.5"></div>
                                                    <div className="h-3 w-36 bg-slate-100 rounded"></div>
                                                </td>
                                                <td className="py-4 px-6"><div className="h-4 w-24 bg-slate-200 rounded"></div></td>
                                                <td className="py-4 px-6"><div className="h-4 w-28 bg-slate-200 rounded"></div></td>
                                                <td className="py-4 px-6"><div className="h-4 w-20 bg-slate-200 rounded"></div></td>
                                                <td className="py-4 px-6"><div className="h-5 w-16 bg-slate-200 rounded-full"></div></td>
                                                <td className="py-4 px-6 text-right"><div className="h-6 w-14 bg-slate-200 rounded ml-auto"></div></td>
                                            </tr>
                                        ))
                                    ) : filteredClients.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                                                No clients found matching your search.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredClients.map((c, index) => {
                                            const isActive = c.status === "active";
                                            return (
                                                <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                                                    {/* Serial Number */}
                                                    <td className="py-4 px-6 font-mono font-bold text-slate-500 whitespace-nowrap">
                                                        {index + 1}
                                                    </td>
                                                    {/* Full Name & Email */}
                                                    <td className="py-4 px-6 whitespace-nowrap">
                                                        <div className="font-bold text-slate-900 text-sm">
                                                            {c.personalInfo.fullName}
                                                        </div>
                                                        <div className="text-xs text-slate-500 font-normal">
                                                            {c.personalInfo.email || "No email"}
                                                        </div>
                                                    </td>

                                                    {/* Mobile */}
                                                    <td className="py-4 px-6 font-mono text-slate-700 whitespace-nowrap">
                                                        {c.personalInfo.mobileNumber}
                                                    </td>

                                                    {/* City / Address */}
                                                    <td className="py-4 px-6 text-slate-600 text-xs whitespace-nowrap">
                                                        <div>{c.address.city || "—"}, {c.address.state || ""}</div>
                                                        <div className="text-[11px] text-slate-400 font-mono">{c.address.pinCode}</div>
                                                    </td>

                                                    {/* Loan Amount & Repayment Option */}
                                                    <td className="py-4 px-6 whitespace-nowrap">
                                                        <div className="font-mono font-bold text-slate-900">
                                                            {formatINR(c.loanAmount)}
                                                        </div>
                                                    </td>

                                                    {/* Status */}
                                                    <td className="py-4 px-6 whitespace-nowrap">
                                                        <span
                                                            className={`inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${isActive
                                                                ? "bg-emerald-100/70 text-emerald-700"
                                                                : "bg-red-100/70 text-red-600"
                                                                }`}
                                                        >
                                                            {c.status.toUpperCase()}
                                                        </span>
                                                    </td>

                                                    {/* Action */}
                                                    <td className="py-4 px-6 text-right whitespace-nowrap">
                                                        <div className="flex items-center justify-end gap-2">
                                                            <Link
                                                                href={`/client/${encodeURIComponent(c.id)}`}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                                                title="View"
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

            {/* DIALOG BOX: + Add New Client Modal */}
            {isAddModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="w-full max-w-3xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
                        {/* Header */}
                        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/60 shrink-0">
                            <div className="flex items-center gap-1">
                                <span className="h-9 w-9 flex items-center justify-center text-black font-bold text-2xl">
                                    +
                                </span>
                                <div>
                                    <h3 className="text-lg font-bold text-slate-900">
                                        Add New Client
                                    </h3>
                                </div>

                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setIsAddModalOpen(false);
                                    resetForm();
                                }}
                                className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center text-lg font-semibold transition-colors cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Modal Form Scrollable Body */}
                        <form onSubmit={handleAddClient} className="px-6 sm:px-8 pt-1 sm:pt-1.5 pb-6 sm:pb-8 space-y-4 overflow-y-auto flex-1">
                            {errorMsg && (
                                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-center justify-between gap-2">
                                    <span>{errorMsg}</span>
                                    <button
                                        type="button"
                                        onClick={() => setErrorMsg("")}
                                        className="text-red-500 hover:text-red-700 font-bold cursor-pointer"
                                    >
                                        ✕
                                    </button>
                                </div>
                            )}
                            {/* Step Indicator */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pb-2 border-b border-slate-100">
                                {[
                                    { step: 1 as const, label: "1. Personal Info" },
                                    { step: 2 as const, label: "2. Address Details" },
                                    { step: 3 as const, label: "3. Loan & Terms" },
                                    { step: 4 as const, label: "4. Calculation" },
                                ].map((item) => (
                                    <button
                                        key={item.step}
                                        type="button"
                                        onClick={() => {
                                            if (currentStep === 1 && item.step > 1 && (!fullName.trim() || !mobileNumber.trim())) {
                                                setErrorMsg("Please fill in Full Name and Mobile Number.");
                                                return;
                                            }
                                            setErrorMsg("");
                                            setCurrentStep(item.step);
                                        }}
                                        className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-extrabold text-center transition-colors cursor-pointer ${currentStep === item.step
                                            ? "bg-[#0545F0] text-white shadow-xs"
                                            : currentStep > item.step
                                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                                                : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                            }`}
                                    >
                                        {item.label}
                                    </button>
                                ))}
                            </div>

                            {/* SECTION 1: Personal Info */}
                            {currentStep === 1 && (
                                <div className="space-y-4">
                                    <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                            1. Personal Information
                                        </h4>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        {/* Full Name */}
                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Full Name *
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                value={fullName}
                                                onChange={(e) => setFullName(e.target.value)}
                                                placeholder="e.g. Rahul Kumar"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0545F0] focus:outline-none focus:ring-1 focus:ring-blue-300"
                                            />
                                        </div>

                                        {/* Mobile Number */}
                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Mobile Number *
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                value={mobileNumber}
                                                onChange={(e) => setMobileNumber(e.target.value)}
                                                placeholder="e.g. 9876543210"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0545F0] focus:outline-none focus:ring-1 focus:ring-blue-300 font-mono"
                                            />
                                        </div>

                                        {/* Email */}
                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Email Address
                                            </label>
                                            <input
                                                type="email"
                                                value={email}
                                                onChange={(e) => setEmail(e.target.value)}
                                                placeholder="e.g. rahul@gmail.com"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0545F0] focus:outline-none focus:ring-1 focus:ring-blue-300"
                                            />
                                        </div>

                                        {/* Date of Birth */}
                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Date of Birth
                                            </label>
                                            <input
                                                type="date"
                                                value={dateOfBirth}
                                                onChange={(e) => setDateOfBirth(e.target.value)}
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none font-mono"
                                            />
                                        </div>

                                        {/* Gender */}
                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Gender
                                            </label>
                                            <select
                                                value={gender}
                                                onChange={(e) => setGender(e.target.value)}
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none cursor-pointer"
                                            >
                                                <option value="male">Male</option>
                                                <option value="female">Female</option>
                                                <option value="other">Other</option>
                                            </select>
                                        </div>

                                        {/* Occupation */}
                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Occupation
                                            </label>
                                            <input
                                                type="text"
                                                value={occupation}
                                                onChange={(e) => setOccupation(e.target.value)}
                                                placeholder="e.g. business / salaried"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* SECTION 2: Address */}
                            {currentStep === 2 && (
                                <div className="space-y-4">


                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <div className="sm:col-span-3">
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Street Address
                                            </label>
                                            <input
                                                type="text"
                                                value={street}
                                                onChange={(e) => setStreet(e.target.value)}
                                                placeholder="e.g. MG Road, Suite 401"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                City
                                            </label>
                                            <input
                                                type="text"
                                                value={city}
                                                onChange={(e) => setCity(e.target.value)}
                                                placeholder="e.g. Pune"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                State
                                            </label>
                                            <select
                                                value={state}
                                                onChange={(e) => setState(e.target.value)}
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                            >
                                                <option value="">Select State</option>
                                                {[
                                                    "Andaman and Nicobar Islands",
                                                    "Andhra Pradesh",
                                                    "Arunachal Pradesh",
                                                    "Assam",
                                                    "Bihar",
                                                    "Chandigarh",
                                                    "Chhattisgarh",
                                                    "Dadra and Nagar Haveli and Daman and Diu",
                                                    "Delhi",
                                                    "Goa",
                                                    "Gujarat",
                                                    "Haryana",
                                                    "Himachal Pradesh",
                                                    "Jammu and Kashmir",
                                                    "Jharkhand",
                                                    "Karnataka",
                                                    "Kerala",
                                                    "Ladakh",
                                                    "Lakshadweep",
                                                    "Madhya Pradesh",
                                                    "Maharashtra",
                                                    "Manipur",
                                                    "Meghalaya",
                                                    "Mizoram",
                                                    "Nagaland",
                                                    "Odisha",
                                                    "Puducherry",
                                                    "Punjab",
                                                    "Rajasthan",
                                                    "Sikkim",
                                                    "Tamil Nadu",
                                                    "Telangana",
                                                    "Tripura",
                                                    "Uttar Pradesh",
                                                    "Uttarakhand",
                                                    "West Bengal",
                                                ].map((st) => (
                                                    <option key={st} value={st}>
                                                        {st}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                Pin Code
                                            </label>
                                            <input
                                                type="text"
                                                value={pinCode}
                                                onChange={(e) => setPinCode(e.target.value)}
                                                placeholder="e.g. 411001"
                                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0545F0] focus:outline-none font-mono"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* SECTION 3: Loan Details & Repayment Options */}
                            {currentStep === 3 && (
                                <>
                                    <div className="space-y-5">

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            {/* Loan Amount - Direct Enter */}
                                            <div>
                                                <div className="flex justify-between items-center mb-1.5">
                                                    <label className="block text-xs font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider">
                                                        Loan Amount (₹) *
                                                    </label>
                                                    <span className="text-xs font-mono font-bold text-[#0545F0]">
                                                        {loanAmount > 0 ? formatINR(loanAmount) : ""}
                                                    </span>
                                                </div>
                                                <div className="relative">
                                                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                                                        ₹
                                                    </span>
                                                    <input
                                                        type="number"
                                                        required
                                                        min="100"
                                                        step="100"
                                                        placeholder="Enter loan amount (e.g. 10000)"
                                                        value={loanAmount || ""}
                                                        onChange={(e) => setLoanAmount(Number(e.target.value))}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-[#0545F0] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                </div>
                                            </div>

                                            {/* Interest Rate & Period - Direct Enter */}
                                            <div>
                                                <div className="flex justify-between items-center mb-1.5">
                                                    <label className="block text-xs font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider">
                                                        Interest Rate (%) *
                                                    </label>
                                                    {/* Interest Period Toggle */}
                                                    <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                                                        <button
                                                            type="button"
                                                            onClick={() => setInterestPeriod("monthly")}
                                                            className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${interestPeriod === "monthly"
                                                                ? "bg-white text-slate-900 shadow-2xs"
                                                                : "text-slate-500 hover:text-slate-700"
                                                                }`}
                                                        >
                                                            Monthly
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setInterestPeriod("yearly")}
                                                            className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${interestPeriod === "yearly"
                                                                ? "bg-white text-slate-900 shadow-2xs"
                                                                : "text-slate-500 hover:text-slate-700"
                                                                }`}
                                                        >
                                                            Yearly
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="relative">
                                                    <input
                                                        type="number"
                                                        required
                                                        step="0.1"
                                                        min="0.1"
                                                        placeholder="Enter interest rate (e.g. 6.0)"
                                                        value={interestRate || ""}
                                                        onChange={(e) => setInterestRate(Number(e.target.value))}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-8 py-2.5 text-sm font-bold text-slate-900 focus:border-[#0545F0] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                                                        %
                                                    </span>
                                                </div>
                                            </div>



                                            {/* Duration */}
                                            <div>
                                                <div className="flex justify-between items-center mb-1.5">
                                                    <label className="block text-xs font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider">
                                                        {repaymentType === "emi" ? "Loan Duration (Months) *" : "Estimated Duration (Months) *"}
                                                    </label>
                                                    <span className="text-xs font-mono font-bold text-slate-500">
                                                        {loanDuration ? `${loanDuration} Months` : ""}
                                                    </span>
                                                </div>
                                                <div className="relative">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="1"
                                                        step="1"
                                                        placeholder="Enter duration in months (e.g. 8)"
                                                        value={loanDuration || ""}
                                                        onChange={(e) => setLoanDuration(Number(e.target.value))}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-[#0545F0] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                </div>
                                            </div>

                                            {/* Start Date */}
                                            <div>
                                                <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                    Loan Start Date *
                                                </label>
                                                <input
                                                    type="date"
                                                    value={startDate}
                                                    onChange={(e) => setStartDate(e.target.value)}
                                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 font-mono focus:border-[#0545F0] focus:outline-none"
                                                />
                                            </div>

                                            {/* Payment Due Date */}
                                            <div>
                                                <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                    Monthly Payment Due Date
                                                </label>
                                                <input
                                                    type="date"
                                                    value={paymentDueDate}
                                                    onChange={(e) => setPaymentDueDate(e.target.value)}
                                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 font-mono focus:border-[#0545F0] focus:outline-none"
                                                />
                                            </div>

                                            {/* Notes */}
                                            <div className="sm:col-span-2">
                                                <label className="block text-sm font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-1.5">
                                                    Notes / Terms (Optional)
                                                </label>
                                                <input
                                                    type="text"
                                                    value={notes}
                                                    onChange={(e) => setNotes(e.target.value)}
                                                    placeholder="e.g. Borrower will clear principal on 8th month"
                                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </>
                            )}

                            {/* SECTION 4: Real-time Calculated Fields Display */}
                            {currentStep === 4 && (
                                <div className="space-y-5">
                                    {/* Option 1 vs Option 2 Visual Selector */}
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider mb-2">
                                            Select Loan Repayment Option *
                                        </label>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            {/* OPTION 1: EMI LOAN */}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRepaymentType("emi");
                                                    setCalculationMethod("reducing_balance");
                                                }}
                                                className={`p-4 rounded-2xl border-2 text-left transition-all cursor-pointer relative ${repaymentType === "emi"
                                                    ? "border-[#0545F0] bg-blue-50/50 shadow-sm"
                                                    : "border-slate-200 bg-white hover:border-slate-300"
                                                    }`}
                                            >
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-extrabold text-sm text-slate-900">
                                                            1: EMI Loan
                                                        </span>
                                                    </div>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-100 text-[#0545F0]">
                                                        Fixed Duration
                                                    </span>
                                                </div>
                                            </button>

                                            {/* OPTION 2: MONTHLY INTEREST LOAN */}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRepaymentType("monthly_interest");
                                                    setCalculationMethod("fixed_monthly");
                                                }}
                                                className={`p-4 rounded-2xl border-2 text-left transition-all cursor-pointer relative ${repaymentType === "monthly_interest"
                                                    ? "border-purple-600 bg-purple-50/50 shadow-sm"
                                                    : "border-slate-200 bg-white hover:border-slate-300"
                                                    }`}
                                            >
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-extrabold text-sm text-slate-900">
                                                            2: Monthly Interest
                                                        </span>
                                                    </div>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-100 text-purple-700">
                                                        Flexible Duration
                                                    </span>
                                                </div>
                                            </button>
                                        </div>
                                    </div>

                                    {!repaymentType ? (
                                        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
                                            <p className="text-xs font-semibold text-slate-600">
                                                Please select <span className="font-bold text-slate-900">Option 1 (EMI Loan)</span> or <span className="font-bold text-slate-900">Option 2 (Monthly Interest)</span> above to continue.
                                            </p>
                                        </div>
                                    ) : (
                                        <>
                                            {/* Duration (Months) Selector in Step 4 */}
                                            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
                                                <div className="flex items-center justify-between">
                                                    <label className="block text-xs font-bold text-slate-700 lowercase first-letter:uppercase tracking-wider">
                                                        {repaymentType === "emi" ? "Select Loan Duration (Months) *" : "Select Estimated Duration (Months) *"}
                                                    </label>
                                                    <span className="text-xs font-mono font-bold text-[#0545F0]">
                                                        {loanDuration ? `${loanDuration} Months` : "Not set"}
                                                    </span>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {[3, 6, 12, 18, 24, 36].map((m) => (
                                                        <button
                                                            key={m}
                                                            type="button"
                                                            onClick={() => setLoanDuration(m)}
                                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${loanDuration === m
                                                                ? "bg-[#0545F0] text-white border-[#0545F0] shadow-xs"
                                                                : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                                                                }`}
                                                        >
                                                            {m}M
                                                        </button>
                                                    ))}
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        step="1"
                                                        placeholder="Custom months"
                                                        value={loanDuration || ""}
                                                        onChange={(e) => setLoanDuration(Number(e.target.value))}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        className="w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 focus:border-[#0545F0] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                </div>
                                            </div>

                                            <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-2xs space-y-4">
                                                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                                                    <div className="text-xs font-bold uppercase tracking-wider text-[#0545F0] flex items-center gap-1.5">
                                                        <span>⚡</span>
                                                        <span>
                                                            {repaymentType === "emi"
                                                                ? "EMI Automated Calculation"
                                                                : "Monthly Interest Automated Calculation"}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[10px] text-slate-400 font-medium hidden sm:inline">Basis:</span>
                                                        <span
                                                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${repaymentType === "monthly_interest"
                                                                ? calculationMethod === "daily"
                                                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                                    : "bg-purple-50 text-purple-700 border-purple-200"
                                                                : calculationMethod === "flat"
                                                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                                                    : "bg-blue-50 text-[#0545F0] border-blue-200"
                                                                }`}
                                                        >
                                                            {calculationMethod === "reducing_balance" && "Reducing Balance EMI"}
                                                            {calculationMethod === "flat" && "Flat Rate EMI"}
                                                            {calculationMethod === "fixed_monthly" && "Fixed Monthly Interest"}
                                                            {calculationMethod === "daily" && "Daily Pro-rata Basis"}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* CASE 1: Monthly Interest - Fixed Monthly */}
                                                {repaymentType === "monthly_interest" && calculationMethod === "fixed_monthly" && (
                                                    <>
                                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                            {/* Monthly Interest Due */}
                                                            <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200/80">
                                                                <div className="text-[10px] text-purple-800 font-bold uppercase tracking-wider">
                                                                    Monthly Interest Due
                                                                </div>
                                                                <div className="text-xl font-black text-purple-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.monthlyInterest) : "—"}
                                                                </div>

                                                            </div>

                                                            {/* Outstanding Principal */}
                                                            <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200/80">
                                                                <div className="text-[10px] text-blue-800 font-bold uppercase tracking-wider">
                                                                    Outstanding Principal
                                                                </div>
                                                                <div className="text-lg font-bold text-blue-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.outstandingPrincipal) : "—"}
                                                                </div>

                                                            </div>

                                                            {/* Total Interest (Projected) */}
                                                            <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80">
                                                                <div className="text-[10px] text-amber-800 font-bold uppercase tracking-wider">
                                                                    {loanDuration}m Total Interest
                                                                </div>
                                                                <div className="text-lg font-bold text-amber-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.totalInterest) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-amber-700 mt-1 font-sans">
                                                                    {calculation && loanDuration > 0 ? `${loanDuration} × ${formatINR(calculation.monthlyInterest)}` : "—"}
                                                                </div>
                                                            </div>

                                                            {/* Total Settlement Amount */}
                                                            <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800">
                                                                <div className="text-[10px] text-slate-300 font-bold uppercase tracking-wider">
                                                                    Total Settlement
                                                                </div>
                                                                <div className="text-lg font-black font-mono mt-0.5 text-white">
                                                                    {calculation ? formatINR(calculation.totalAmountPayable) : "—"}
                                                                </div>

                                                            </div>
                                                        </div>

                                                    </>
                                                )}

                                                {/* CASE 2: Monthly Interest - Daily Pro-rata */}
                                                {repaymentType === "monthly_interest" && calculationMethod === "daily" && (
                                                    <>
                                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                            {/* Daily Interest Rate */}
                                                            <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200/80">
                                                                <div className="text-[10px] text-indigo-800 font-bold uppercase tracking-wider">
                                                                    Daily Interest Rate
                                                                </div>
                                                                <div className="text-xl font-black text-indigo-700 font-mono mt-0.5">
                                                                    {calculation
                                                                        ? formatINR(Number(((calculation.principalAmount * (calculation.monthlyRate / 100)) / 30).toFixed(2)))
                                                                        : "—"}
                                                                    <span className="text-xs font-semibold text-indigo-500 font-sans"> /day</span>
                                                                </div>
                                                                <div className="text-[10px] text-indigo-600 mt-1 font-sans">
                                                                    Har din ka pro-rata hisaab
                                                                </div>
                                                            </div>

                                                            {/* Est. 30 Days Interest */}
                                                            <div className="p-3.5 rounded-xl bg-purple-50/60 border border-purple-200/80">
                                                                <div className="text-[10px] text-purple-800 font-bold uppercase tracking-wider">
                                                                    Est. Monthly Interest
                                                                </div>
                                                                <div className="text-lg font-bold text-purple-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.monthlyInterest) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-purple-600 mt-1 font-sans">
                                                                    ~30 dino ka interest
                                                                </div>
                                                            </div>

                                                            {/* Outstanding Principal */}
                                                            <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200/80">
                                                                <div className="text-[10px] text-blue-800 font-bold uppercase tracking-wider">
                                                                    Outstanding Principal
                                                                </div>
                                                                <div className="text-lg font-bold text-blue-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.outstandingPrincipal) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-blue-600 mt-1 font-sans">
                                                                    Principal amount pending
                                                                </div>
                                                            </div>

                                                            {/* Settlement Rule */}
                                                            <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800">
                                                                <div className="text-[10px] text-slate-300 font-bold uppercase tracking-wider">
                                                                    Settlement Rule
                                                                </div>
                                                                <div className="text-sm font-black font-mono mt-1 text-white">
                                                                    Principal + (Days × Daily)
                                                                </div>
                                                                <div className="text-[10px] text-slate-400 mt-1 font-sans">
                                                                    Active dino ka hisaab
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-100 text-xs text-indigo-900 flex items-start gap-2">
                                                            <span className="text-sm">📌</span>
                                                            <div>
                                                                <strong>Daily Pro-rata Basis Selected:</strong> Borrower jitne din loan active rakhega, keval utne dino ka per-day (approx <strong>{calculation ? formatINR(Number(((calculation.principalAmount * (calculation.monthlyRate / 100)) / 30).toFixed(2))) : "₹0"}/day</strong>) interest calculate hoga. Beech mein kisi bhi din settle karne par actual active dino ka hisaab banega.
                                                            </div>
                                                        </div>
                                                    </>
                                                )}

                                                {/* CASE 3: EMI - Reducing Balance */}
                                                {repaymentType === "emi" && calculationMethod === "reducing_balance" && (
                                                    <>
                                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                            {/* Monthly EMI */}
                                                            <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80">
                                                                <div className="text-[10px] text-emerald-800 font-bold uppercase tracking-wider">
                                                                    Monthly EMI
                                                                </div>
                                                                <div className="text-xl font-black text-emerald-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.monthlyEMI) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-emerald-600 mt-1 font-sans">
                                                                    Principal + Reducing Interest
                                                                </div>
                                                            </div>

                                                            {/* Monthly Interest (M1) */}
                                                            <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80">
                                                                <div className="text-[10px] text-amber-800 font-bold uppercase tracking-wider">
                                                                    Month 1 Interest
                                                                </div>
                                                                <div className="text-lg font-bold text-amber-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.monthlyInterest) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-amber-700 mt-1 font-sans">
                                                                    Decreases every month
                                                                </div>
                                                            </div>

                                                            {/* Total Interest */}
                                                            <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80">
                                                                <div className="text-[10px] text-amber-800 font-bold uppercase tracking-wider">
                                                                    Total Interest
                                                                </div>
                                                                <div className="text-lg font-bold text-amber-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.totalInterest) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-amber-700 mt-1 font-sans">
                                                                    {calculation && loanDuration > 0 ? `Over ${loanDuration} months` : "—"}
                                                                </div>
                                                            </div>

                                                            {/* Total Investment Payable */}
                                                            <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800">
                                                                <div className="text-[10px] text-slate-300 font-bold uppercase tracking-wider">
                                                                    Total Payable
                                                                </div>
                                                                <div className="text-lg font-black font-mono mt-0.5 text-white">
                                                                    {calculation ? formatINR(calculation.totalAmountPayable) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-slate-400 mt-1 font-sans">
                                                                    Loan fully cleared (₹0 balance)
                                                                </div>
                                                            </div>
                                                        </div>

                                                    </>
                                                )}

                                                {/* CASE 4: EMI - Flat Interest */}
                                                {repaymentType === "emi" && calculationMethod === "flat" && (
                                                    <>
                                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                            {/* Monthly Flat EMI */}
                                                            <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80">
                                                                <div className="text-[10px] text-blue-800 font-bold uppercase tracking-wider">
                                                                    Monthly Flat EMI
                                                                </div>
                                                                <div className="text-xl font-black text-[#0545F0] font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.monthlyEMI) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-blue-600 mt-1 font-sans">
                                                                    Fixed equal installment
                                                                </div>
                                                            </div>

                                                            {/* Fixed Monthly Interest */}
                                                            <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80">
                                                                <div className="text-[10px] text-amber-800 font-bold uppercase tracking-wider">
                                                                    Fixed Monthly Interest
                                                                </div>
                                                                <div className="text-lg font-bold text-amber-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.monthlyInterest) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-amber-700 mt-1 font-sans">
                                                                    Har month same interest
                                                                </div>
                                                            </div>

                                                            {/* Total Flat Interest */}
                                                            <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80">
                                                                <div className="text-[10px] text-amber-800 font-bold uppercase tracking-wider">
                                                                    Total Flat Interest
                                                                </div>
                                                                <div className="text-lg font-bold text-amber-700 font-mono mt-0.5">
                                                                    {calculation ? formatINR(calculation.totalInterest) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-amber-700 mt-1 font-sans">
                                                                    {calculation && loanDuration > 0 ? `${loanDuration} × ${formatINR(calculation.monthlyInterest)}` : "—"}
                                                                </div>
                                                            </div>

                                                            {/* Total Investment Payable */}
                                                            <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800">
                                                                <div className="text-[10px] text-slate-300 font-bold uppercase tracking-wider">
                                                                    Total Payable
                                                                </div>
                                                                <div className="text-lg font-black font-mono mt-0.5 text-white">
                                                                    {calculation ? formatINR(calculation.totalAmountPayable) : "—"}
                                                                </div>
                                                                <div className="text-[10px] text-slate-400 mt-1 font-sans">
                                                                    Principal + Flat Interest
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-100 text-xs text-amber-900 flex items-start gap-2">
                                                            <span className="text-sm">📌</span>
                                                            <div>
                                                                <strong>Flat Interest Basis Selected:</strong> Har mahine interest poore shuruwati principal (<strong>{calculation ? formatINR(calculation.principalAmount) : "₹0"}</strong>) par fix (<strong>{calculation ? formatINR(calculation.monthlyInterest) : "₹0"}/mo</strong>) lagta hai. Monthly EMI <strong>{calculation ? formatINR(calculation.monthlyEMI) : "₹0"}</strong> fix rahegi.
                                                            </div>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}

                            {/* Modal Footer */}
                            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsAddModalOpen(false);
                                        resetForm();
                                    }}
                                    className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <div className="flex items-center gap-3">
                                    {currentStep > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setErrorMsg("");
                                                setCurrentStep((prev) => (prev - 1) as 1 | 2 | 3 | 4);
                                            }}
                                            className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                                        >
                                            Back
                                        </button>
                                    )}
                                    {currentStep < 4 ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (currentStep === 1 && (!fullName.trim() || !mobileNumber.trim())) {
                                                    setErrorMsg("Please fill in Full Name and Mobile Number.");
                                                    return;
                                                }
                                                setErrorMsg("");
                                                setCurrentStep((prev) => (prev + 1) as 1 | 2 | 3 | 4);
                                            }}
                                            className="rounded-xl bg-[#0545F0] hover:bg-blue-700 text-white font-bold text-xs px-6 py-2.5 transition-all shadow-xs cursor-pointer"
                                        >
                                            Next
                                        </button>
                                    ) : repaymentType ? (
                                        <button
                                            type="submit"
                                            disabled={isSubmitting}
                                            className="rounded-xl bg-[#0B1528] hover:bg-slate-800 text-white font-bold text-xs px-6 py-2.5 transition-all shadow-xs cursor-pointer flex items-center gap-2 disabled:opacity-50"
                                        >
                                            {isSubmitting ? (
                                                <>
                                                    <div className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                                    <span>Saving to Database...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <span>Complete</span>
                                                </>
                                            )}
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )
            }

            {/* MODAL: View Client Details & Schedule */}
            {
                selectedClient && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                        <div className="w-full max-w-4xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
                            {/* Header */}
                            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/60 shrink-0">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-base font-bold text-slate-900">
                                            {selectedClient.personalInfo.fullName}
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                                            {selectedClient.status}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        📱 {selectedClient.personalInfo.mobileNumber} · ✉️ {selectedClient.personalInfo.email || "No email"} · 📍 {selectedClient.address.city}, {selectedClient.address.state}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setSelectedClient(null)}
                                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center text-lg font-semibold transition-colors cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>

                            {/* Modal Body */}
                            <div className="p-6 space-y-6 overflow-y-auto flex-1 text-xs">
                                {/* Personal Info & Address Summary */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                                        <div className="font-bold text-slate-900 text-sm border-b border-slate-200/60 pb-1.5">
                                            Personal Information
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Gender:</span>
                                            <span className="font-semibold capitalize text-slate-800">{selectedClient.personalInfo.gender}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Date of Birth:</span>
                                            <span className="font-mono text-slate-800">{selectedClient.personalInfo.dateOfBirth || "—"}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Occupation:</span>
                                            <span className="font-semibold capitalize text-slate-800">{selectedClient.personalInfo.occupation}</span>
                                        </div>
                                    </div>

                                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                                        <div className="font-bold text-slate-900 text-sm border-b border-slate-200/60 pb-1.5">
                                            Address Details
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Street:</span>
                                            <span className="font-medium text-slate-800">{selectedClient.address.street || "—"}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">City / State:</span>
                                            <span className="font-semibold text-slate-800">{selectedClient.address.city}, {selectedClient.address.state}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">Pin Code / Country:</span>
                                            <span className="font-mono text-slate-800">{selectedClient.address.pinCode} ({selectedClient.address.country})</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Loan Calculation Breakdown Grid */}
                                <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-4">
                                    <div className="font-bold text-sm text-slate-900 border-b border-slate-100 pb-2 flex justify-between items-center">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[#0545F0] font-bold">Loan Financial Summary</span>
                                            {selectedClient.repaymentType === "monthly_interest" ? (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-purple-50 text-purple-700 border border-purple-200">
                                                    Monthly Interest Loan
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-50 text-[#0545F0] border border-blue-200">
                                                    EMI Loan
                                                </span>
                                            )}
                                        </div>
                                        <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-slate-50 text-slate-700 border border-slate-200 font-semibold">
                                            {selectedClient.interestRate}% {selectedClient.interestPeriod || "Monthly"} · {selectedClient.loanDuration} Months
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                            <div className="text-[10px] text-slate-500 font-sans font-bold uppercase tracking-wider">
                                                {selectedClient.repaymentType === "monthly_interest" ? "Outstanding Principal" : "Principal Amount"}
                                            </div>
                                            <div className="text-base font-bold text-slate-900 mt-0.5">
                                                {formatINR(selectedClient.repaymentType === "monthly_interest" ? (selectedClient.outstandingPrincipal ?? selectedClient.loanAmount) : selectedClient.loanAmount)}
                                            </div>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200/80">
                                            <div className="text-[10px] text-emerald-800 font-sans font-bold uppercase tracking-wider">
                                                {selectedClient.repaymentType === "monthly_interest" ? "Monthly Interest Due" : "Monthly EMI"}
                                            </div>
                                            <div className="text-base font-black text-emerald-700 mt-0.5">
                                                {formatINR(selectedClient.repaymentType === "monthly_interest" ? selectedClient.monthlyInterest : selectedClient.monthlyEMI)}
                                            </div>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200/80">
                                            <div className="text-[10px] text-amber-800 font-sans font-bold uppercase tracking-wider">Total Interest</div>
                                            <div className="text-base font-bold text-amber-700 mt-0.5">{formatINR(selectedClient.totalInterest)}</div>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-slate-900 text-white border border-slate-800">
                                            <div className="text-[10px] text-slate-300 font-sans font-bold uppercase tracking-wider">
                                                {selectedClient.repaymentType === "monthly_interest" ? "Total Settlement" : "Total Payable"}
                                            </div>
                                            <div className="text-base font-black text-white mt-0.5">{formatINR(selectedClient.totalAmountPayable)}</div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Footer */}
                            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
                                <div className="text-xs text-slate-500 font-mono">
                                    Disbursal Date: <strong>{selectedClient.startDate}</strong>
                                </div>
                                <div className="flex items-center gap-2">
                                    {isAdmin && (
                                        <button
                                            type="button"
                                            onClick={() => setClientToDelete(selectedClient)}
                                            className="px-3.5 py-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 text-xs font-bold cursor-pointer transition-colors"
                                        >
                                            Delete Client
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setSelectedClient(null)}
                                        className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* MODAL: Delete Confirmation */}
            {
                clientToDelete && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-center space-y-4">
                            <div className="h-14 w-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center text-2xl mx-auto border border-red-100">
                                🗑️
                            </div>

                            <div>
                                <h3 className="text-lg font-bold text-slate-900">
                                    Are you sure you want to delete?
                                </h3>
                                <p className="text-xs text-slate-500 mt-1">
                                    Aap client <strong className="text-slate-800">{clientToDelete.personalInfo.fullName}</strong> ko delete karna chahte hain?
                                </p>
                            </div>

                            <div className="flex items-center gap-3 pt-2">
                                <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setClientToDelete(null)}
                                    className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                                >
                                    No, Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={handleConfirmDelete}
                                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                    {isDeleting ? "Deleting..." : "Yes, Delete"}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }
        </div >
    );
}

export default function ClientPage() {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-screen items-center justify-center bg-white text-slate-500">
                    <div className="flex items-center gap-3">
                        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0545F0] border-t-transparent" />
                        <span>Loading Clients...</span>
                    </div>
                </div>
            }
        >
            <ClientManagementContent />
        </Suspense>
    );
}
