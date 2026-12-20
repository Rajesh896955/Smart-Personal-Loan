"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter, useParams } from "next/navigation";
import {
    doc,
    getDoc,
    collection,
    query,
    where,
    getDocs,
    deleteDoc,
    setDoc,
    type FirestoreError,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import Sidebar from "@/app/components/sidebar";
import { formatINR, calculateLoan, type CalculationMethod } from "@/utils/loanCalculator";
import {
    getCachedClientById,
    updateCachedClient,
    removeCachedClient,
    type CachedClient,
} from "@/lib/dataCache";

interface ClientDetailData {
    id: string;
    clientId: string;
    personalInfo: {
        fullName: string;
        mobileNumber: string;
        email: string;
        dateOfBirth: string;
        gender: string;
        occupation: string;
        profileImage?: string;
    };
    address: {
        street: string;
        city: string;
        state: string;
        pinCode: string;
        country: string;
    };
    loanAmount: number;
    interestRate: number;
    interestType: string;
    interestPeriod?: "monthly" | "yearly";
    repaymentType?: "emi" | "monthly_interest";
    calculationMethod?: string;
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
    status: string;
    createdAt?: unknown;
    createdBy?: string;
}

interface InstallmentItem {
    id: string;
    installmentNumber: number;
    dueDate: string;
    principalAmount: number;
    interestAmount: number;
    installmentAmount: number;
    remainingBalance: number;
    paymentType?: string;
    notes?: string;
    status: string;
    paidAmount?: number;
    paidDate?: string;
    paymentMode?: string;
    paymentRemarks?: string;
    reversalReason?: string;
}

function ClientDetailContent() {
    const router = useRouter();
    const params = useParams();
    const id = (params?.id as string) || "";
    const { user, loading: authLoading } = useAuth();

    // Instant data from memory cache
    const cachedClient = useMemo(() => getCachedClientById(id), [id]);
    const [client, setClient] = useState<ClientDetailData | null>(
        (cachedClient as unknown as ClientDetailData) || null
    );

    // Initial instant schedule from cached client parameters
    const initialSchedule = useMemo(() => {
        if (!cachedClient || !cachedClient.loanAmount) return [];
        const calc = calculateLoan({
            amount: cachedClient.loanAmount,
            interestRate: cachedClient.interestRate,
            interestPeriod: (cachedClient.interestPeriod as "monthly" | "yearly") || "monthly",
            repaymentType: (cachedClient.repaymentType as "emi" | "monthly_interest") || "emi",
            calculationMethod: (cachedClient.calculationMethod as CalculationMethod) || undefined,
            months: cachedClient.loanDuration,
            startDate: cachedClient.startDate,
            paymentDueDate: cachedClient.paymentDueDate,
        });
        if (!calc?.schedule) return [];
        return calc.schedule.map((s) => ({
            id: `calc-${s.month}`,
            installmentNumber: s.month,
            dueDate: s.dueDate || "—",
            principalAmount: s.principal,
            interestAmount: s.interest,
            installmentAmount: s.emi,
            remainingBalance: s.remainingBalance,
            paymentType: s.type,
            notes: s.notes,
            status: "pending",
        }));
    }, [cachedClient]);

    const [payments, setPayments] = useState<InstallmentItem[]>(initialSchedule);
    const [loading, setLoading] = useState<boolean>(!cachedClient);
    const [errorMsg, setErrorMsg] = useState<string>("");
    const [successMsg, setSuccessMsg] = useState<string>("");
    const [isDeleting, setIsDeleting] = useState<boolean>(false);
    const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
    const [showEditModal, setShowEditModal] = useState<boolean>(false);
    const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
    const [editForm, setEditForm] = useState({
        fullName: "",
        mobileNumber: "",
        email: "",
        dateOfBirth: "",
        gender: "",
        occupation: "",
        street: "",
        city: "",
        state: "",
        pinCode: "",
        country: "India",
        loanAmount: "",
        interestRate: "",
        interestPeriod: "monthly" as "monthly" | "yearly",
        loanDuration: "",
        repaymentType: "emi" as "emi" | "monthly_interest",
        calculationMethod: "reducing_balance" as CalculationMethod,
        startDate: "",
        paymentDueDate: "",
        status: "active",
        notes: "",
    });
    const [isTogglingStatus, setIsTogglingStatus] = useState<boolean>(false);
    const isActiveStatus = (client?.status || "active").toLowerCase() === "active";

    // Filter payments: 'pending' (default - paid ones are hidden/un-visual), 'paid', 'all'
    const [paymentFilter, setPaymentFilter] = useState<"pending" | "paid" | "all">("pending");
    const [paymentPage, setPaymentPage] = useState<number>(1);
    const ITEMS_PER_PAGE = 12;
    const pendingCount = useMemo(() => payments.filter((p) => p.status !== "paid").length, [payments]);
    const paidCount = useMemo(() => payments.filter((p) => p.status === "paid").length, [payments]);
    const displayedPayments = useMemo(() => {
        if (paymentFilter === "pending") {
            return payments.filter((p) => p.status !== "paid");
        }
        if (paymentFilter === "paid") {
            return payments.filter((p) => p.status === "paid");
        }
        return payments;
    }, [payments, paymentFilter]);

    const totalPaymentPages = Math.max(1, Math.ceil(displayedPayments.length / ITEMS_PER_PAGE));
    const paginatedPayments = useMemo(() => {
        const start = (paymentPage - 1) * ITEMS_PER_PAGE;
        return displayedPayments.slice(start, start + ITEMS_PER_PAGE);
    }, [displayedPayments, paymentPage]);

    useEffect(() => {
        setPaymentPage(1);
    }, [paymentFilter, displayedPayments.length]);

    // Payment Modal State
    const [payModalPayment, setPayModalPayment] = useState<InstallmentItem | null>(null);
    const [payDate, setPayDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
    const [payAmount, setPayAmount] = useState<number>(0);
    const [payMode, setPayMode] = useState<string>("Cash");
    const [payRemarks, setPayRemarks] = useState<string>("");
    const [isSubmittingPay, setIsSubmittingPay] = useState<boolean>(false);

    // Reversal (Reason) Modal State
    const [revertModalPayment, setRevertModalPayment] = useState<InstallmentItem | null>(null);
    const [reversalReason, setReversalReason] = useState<string>("");
    const [isSubmittingRevert, setIsSubmittingRevert] = useState<boolean>(false);

    // Edit Loan Breakdown Modal State
    const [isEditLoanOpen, setIsEditLoanOpen] = useState<boolean>(false);
    const [editLoanAmount, setEditLoanAmount] = useState<string>("");
    const [editInterestRate, setEditInterestRate] = useState<string>("");
    const [editInterestPeriod, setEditInterestPeriod] = useState<"monthly" | "yearly">("monthly");
    const [editLoanDuration, setEditLoanDuration] = useState<string>("");
    const [editRepaymentType, setEditRepaymentType] = useState<"emi" | "monthly_interest">("emi");
    const [editCalculationMethod, setEditCalculationMethod] = useState<CalculationMethod>("reducing_balance");
    const [editLoanNotes, setEditLoanNotes] = useState<string>("");
    const [isSavingLoanEdit, setIsSavingLoanEdit] = useState<boolean>(false);

    // Edit Installment Modal State
    const [editPayment, setEditPayment] = useState<InstallmentItem | null>(null);
    const [editPayDueDate, setEditPayDueDate] = useState<string>("");
    const [editPayPrincipal, setEditPayPrincipal] = useState<string>("");
    const [editPayInterest, setEditPayInterest] = useState<string>("");
    const [editPayAmount, setEditPayAmount] = useState<string>("");
    const [editPayBalance, setEditPayBalance] = useState<string>("");
    const [isSavingPaymentEdit, setIsSavingPaymentEdit] = useState<boolean>(false);

    const isAdmin = user?.role === "admin";
    const isViewer = user?.role === "view" || user?.role === "viewer";

    useEffect(() => {
        if (!id || authLoading || !user) return;
        let isMounted = true;
        const cleanId = decodeURIComponent(id);

        Promise.allSettled([
            getDoc(doc(db, "clients", cleanId)),
            getDocs(
                query(collection(db, "loan_payments"), where("clientId", "==", cleanId))
            ),
        ])
            .then(async ([directDocRes, paySnapRes]) => {
                if (!isMounted) return;
                let snap =
                    directDocRes.status === "fulfilled" && directDocRes.value.exists()
                        ? directDocRes.value
                        : null;

                if (!snap) {
                    const q = query(collection(db, "clients"), where("clientId", "==", cleanId));
                    const querySnap = await getDocs(q);
                    if (!isMounted) return;
                    if (!querySnap.empty) {
                        snap = querySnap.docs[0];
                    }
                }

                if (!snap || !snap.exists()) {
                    if (!client) setErrorMsg(`Client not found with ID: ${id}`);
                    setLoading(false);
                    return;
                }

                const data = snap.data();
                const rawPersonal = (data.personalInfo as Record<string, unknown>) || {};
                const rawAddress = (data.address as Record<string, unknown>) || {};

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
                const remaining = Number(data.remainingBalance) || totalPayable;

                const clientRecord: ClientDetailData = {
                    id: snap.id,
                    clientId: (data.clientId as string) || snap.id,
                    personalInfo: {
                        fullName: (rawPersonal.fullName as string) || (data.name as string) || "Unnamed",
                        mobileNumber: (rawPersonal.mobileNumber as string) || (data.phone as string) || "—",
                        email: (rawPersonal.email as string) || (data.email as string) || "",
                        dateOfBirth: (rawPersonal.dateOfBirth as string) || "",
                        gender: (rawPersonal.gender as string) || "male",
                        occupation: (rawPersonal.occupation as string) || "business",
                        profileImage: (rawPersonal.profileImage as string) || "",
                    },
                    address: {
                        street: (rawAddress.street as string) || "",
                        city: (rawAddress.city as string) || "Pune",
                        state: (rawAddress.state as string) || "Maharashtra",
                        pinCode: (rawAddress.pinCode as string) || "",
                        country: (rawAddress.country as string) || "India",
                    },
                    loanAmount: principal,
                    interestRate: rate,
                    interestType: (data.interestType as string) || "monthly",
                    interestPeriod: (data.interestPeriod as "monthly" | "yearly") || "monthly",
                    repaymentType: (data.repaymentType as "emi" | "monthly_interest") || "emi",
                    calculationMethod: (data.calculationMethod as string) || undefined,
                    loanDuration: duration,
                    startDate: (data.startDate as string) || "—",
                    paymentDueDate: (data.paymentDueDate as string) || "",
                    notes: (data.notes as string) || "",
                    monthlyEMI: emi,
                    monthlyInterest: monthlyInt,
                    totalInterest: totalInt,
                    totalAmountPayable: totalPayable,
                    remainingBalance: remaining,
                    outstandingPrincipal: Number(data.outstandingPrincipal ?? principal),
                    principalPaid: Number(data.principalPaid || 0),
                    interestPaid: Number(data.interestPaid || 0),
                    status: (data.status as string) || "active",
                    createdAt: data.createdAt,
                    createdBy: (data.createdBy as string) || "admin",
                };

                setClient(clientRecord);
                updateCachedClient(clientRecord as unknown as CachedClient);

                const pList: InstallmentItem[] = [];
                if (paySnapRes.status === "fulfilled" && !paySnapRes.value.empty) {
                    paySnapRes.value.forEach((pDoc) => {
                        const pData = pDoc.data();
                        pList.push({
                            id: pDoc.id,
                            installmentNumber: Number(pData.installmentNumber) || 0,
                            dueDate: (pData.dueDate as string) || "—",
                            principalAmount: Number(pData.principalAmount) || 0,
                            interestAmount: Number(pData.interestAmount) || 0,
                            installmentAmount: Number(pData.installmentAmount) || 0,
                            remainingBalance: Number(pData.remainingBalance) || 0,
                            paymentType: (pData.paymentType as string) || "",
                            notes: (pData.notes as string) || "",
                            status: (pData.status as string) || "pending",
                            paidAmount: Number(pData.paidAmount) || 0,
                            paidDate: (pData.paidDate as string) || "",
                            paymentMode: (pData.paymentMode as string) || "",
                            paymentRemarks: (pData.paymentRemarks as string) || "",
                            reversalReason: (pData.reversalReason as string) || "",
                        });
                    });
                }

                if (pList.length === 0 && principal > 0) {
                    const calc = calculateLoan({
                        amount: principal,
                        interestRate: rate,
                        interestPeriod: (data.interestPeriod as "monthly" | "yearly") || "monthly",
                        repaymentType: (data.repaymentType as "emi" | "monthly_interest") || "emi",
                        calculationMethod: (data.calculationMethod as CalculationMethod) || undefined,
                        months: duration,
                        startDate: (data.startDate as string) || undefined,
                        paymentDueDate: (data.paymentDueDate as string) || undefined,
                    });
                    if (calc && calc.schedule) {
                        calc.schedule.forEach((s) => {
                            pList.push({
                                id: `calc-${s.month}`,
                                installmentNumber: s.month,
                                dueDate: s.dueDate || "—",
                                principalAmount: s.principal,
                                interestAmount: s.interest,
                                installmentAmount: s.emi,
                                remainingBalance: s.remainingBalance,
                                paymentType: s.type,
                                notes: s.notes,
                                status: "pending",
                            });
                        });
                    }
                } else if (pList.length > 0 && principal > 0 && duration > 0) {
                    const calc = calculateLoan({
                        amount: principal,
                        interestRate: rate,
                        interestPeriod: (data.interestPeriod as "monthly" | "yearly") || "monthly",
                        repaymentType: (data.repaymentType as "emi" | "monthly_interest") || "emi",
                        calculationMethod: (data.calculationMethod as CalculationMethod) || undefined,
                        months: duration,
                        startDate: (data.startDate as string) || undefined,
                        paymentDueDate: (data.paymentDueDate as string) || undefined,
                    });
                    const byMonth = new Map(pList.map((p) => [p.installmentNumber, p]));
                    const reconciled: InstallmentItem[] = [];
                    if (calc && calc.schedule) {
                        calc.schedule.forEach((s) => {
                            const existing = byMonth.get(s.month);
                            if (existing) {
                                reconciled.push(existing);
                            } else {
                                reconciled.push({
                                    id: `calc-${s.month}`,
                                    installmentNumber: s.month,
                                    dueDate: s.dueDate || "—",
                                    principalAmount: s.principal,
                                    interestAmount: s.interest,
                                    installmentAmount: s.emi,
                                    remainingBalance: s.remainingBalance,
                                    paymentType: s.type,
                                    notes: s.notes,
                                    status: "pending",
                                });
                            }
                        });
                    }
                    // Preserve any paid installments beyond duration
                    pList.forEach((p) => {
                        if (p.installmentNumber > duration && p.status === "paid") {
                            reconciled.push(p);
                        }
                    });
                    pList.length = 0;
                    pList.push(...reconciled);
                }

                pList.sort((a, b) => a.installmentNumber - b.installmentNumber);
                setPayments(pList);
                setLoading(false);
            })
            .catch((err: unknown) => {
                if (!isMounted) return;
                const error = err as FirestoreError;
                setErrorMsg(error?.message || "Failed to load client details.");
                setLoading(false);
            });

        return () => {
            isMounted = false;
        };
    }, [id, authLoading, user, client]);

    const handleDelete = async () => {
        if (!isAdmin || !client) return;
        setIsDeleting(true);
        try {
            const deletePromises: Promise<unknown>[] = [
                deleteDoc(doc(db, "clients", client.id)),
            ];

            // If clientId is also queryable in clients collection separately
            if (client.clientId && client.clientId !== client.id) {
                const clientSnap = await getDocs(
                    query(collection(db, "clients"), where("clientId", "==", client.clientId))
                );
                clientSnap.forEach((cDoc) => {
                    if (cDoc.id !== client.id) {
                        deletePromises.push(deleteDoc(cDoc.ref));
                    }
                });
            }

            // Delete ALL payments associated with this client
            const paySnap1 = await getDocs(
                query(collection(db, "loan_payments"), where("clientId", "==", client.clientId))
            );
            paySnap1.forEach((pDoc) => {
                deletePromises.push(deleteDoc(pDoc.ref));
            });

            if (client.id !== client.clientId) {
                const paySnap2 = await getDocs(
                    query(collection(db, "loan_payments"), where("clientId", "==", client.id))
                );
                paySnap2.forEach((pDoc) => {
                    deletePromises.push(deleteDoc(pDoc.ref));
                });
            }

            await Promise.all(deletePromises);

            removeCachedClient(client.id);
            if (client.clientId) {
                removeCachedClient(client.clientId);
            }

            router.push("/client");
        } catch (err: unknown) {
            const error = err as FirestoreError;
            console.error("Failed to delete client and associated data:", error);
            setErrorMsg(error?.message || "Failed to delete client and associated database records.");
            setIsDeleting(false);
            setShowDeleteModal(false);
        }
    };

    const handleToggleStatus = async () => {
        if (!isAdmin || !client || isTogglingStatus) return;
        const newStatus = isActiveStatus ? "inactive" : "active";
        setIsTogglingStatus(true);
        try {
            await setDoc(
                doc(db, "clients", client.id),
                {
                    status: newStatus,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

            if (cachedClient) {
                updateCachedClient({ ...cachedClient, status: newStatus });
            }

            setClient((prev) => (prev ? { ...prev, status: newStatus } : null));
            setSuccessMsg(`Client status updated to ${newStatus.toUpperCase()}`);
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            console.error("Failed to toggle client status:", error);
            setErrorMsg(error?.message || "Failed to update status in database. Please try again.");
        } finally {
            setIsTogglingStatus(false);
        }
    };

    const openEditModal = () => {
        if (!client) return;
        setEditForm({
            fullName: client.personalInfo?.fullName || "",
            mobileNumber: client.personalInfo?.mobileNumber || "",
            email: client.personalInfo?.email || "",
            dateOfBirth: client.personalInfo?.dateOfBirth || "",
            gender: client.personalInfo?.gender || "",
            occupation: client.personalInfo?.occupation || "",
            street: client.address?.street || "",
            city: client.address?.city || "",
            state: client.address?.state || "",
            pinCode: client.address?.pinCode || "",
            country: client.address?.country || "India",
            loanAmount: String(client.loanAmount || ""),
            interestRate: String(client.interestRate ?? ""),
            interestPeriod: client.interestPeriod || "monthly",
            loanDuration: String(client.loanDuration || ""),
            repaymentType: client.repaymentType || "emi",
            calculationMethod: (client.calculationMethod as CalculationMethod) || "reducing_balance",
            startDate: client.startDate || "",
            paymentDueDate: client.paymentDueDate || "",
            status: client.status || "active",
            notes: client.notes || "",
        });
        setShowEditModal(true);
    };

    const syncInstallmentsAfterLoanEdit = async (
        calc: NonNullable<ReturnType<typeof calculateLoan>>
    ) => {
        if (!calc.schedule) return;
        const existingByMonth = new Map(payments.map((p) => [p.installmentNumber, p]));
        const nextPayments: InstallmentItem[] = [];

        for (const s of calc.schedule) {
            const existing = existingByMonth.get(s.month);
            if (existing && existing.status === "paid") {
                nextPayments.push(existing);
                continue;
            }
            const updatedFields = {
                dueDate: s.dueDate || "—",
                principalAmount: s.principal,
                interestAmount: s.interest,
                installmentAmount: s.emi,
                remainingBalance: s.remainingBalance,
                paymentType: s.type,
                notes: s.notes,
            };
            if (existing && !existing.id.startsWith("calc-")) {
                await setDoc(doc(db, "loan_payments", existing.id), updatedFields, { merge: true });
                nextPayments.push({ ...existing, ...updatedFields });
            } else {
                nextPayments.push({
                    id: `calc-${s.month}`,
                    installmentNumber: s.month,
                    ...updatedFields,
                    status: existing?.status || "pending",
                });
            }
        }

        for (const existing of payments) {
            if (
                existing.installmentNumber > calc.schedule.length &&
                existing.status !== "paid" &&
                !existing.id.startsWith("calc-")
            ) {
                await deleteDoc(doc(db, "loan_payments", existing.id));
            }
        }

        nextPayments.sort((a, b) => a.installmentNumber - b.installmentNumber);
        setPayments(nextPayments);
    };

    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isAdmin || !client || isSavingEdit) return;
        if (!editForm.fullName.trim() || !editForm.mobileNumber.trim()) {
            setErrorMsg("Full name and mobile number are required.");
            return;
        }
        const amount = Number(editForm.loanAmount);
        const rate = Number(editForm.interestRate);
        const duration = Number(editForm.loanDuration);
        if (!amount || amount <= 0 || isNaN(rate) || rate < 0 || !duration || duration <= 0) {
            setErrorMsg("Please enter valid loan amount, interest rate, and duration.");
            return;
        }
        const calc = calculateLoan({
            amount,
            interestRate: rate,
            interestPeriod: editForm.interestPeriod,
            months: duration,
            calculationMethod: editForm.calculationMethod,
            repaymentType: editForm.repaymentType,
            startDate: editForm.startDate || undefined,
            paymentDueDate: editForm.paymentDueDate || undefined,
        });
        if (!calc) {
            setErrorMsg("Invalid loan calculation parameters.");
            return;
        }

        setIsSavingEdit(true);
        setErrorMsg("");
        try {
            const updatedPersonalInfo = {
                ...client.personalInfo,
                fullName: editForm.fullName.trim(),
                mobileNumber: editForm.mobileNumber.trim(),
                email: editForm.email.trim(),
                dateOfBirth: editForm.dateOfBirth,
                gender: editForm.gender,
                occupation: editForm.occupation.trim(),
            };
            const updatedAddress = {
                ...client.address,
                street: editForm.street.trim(),
                city: editForm.city.trim(),
                state: editForm.state.trim(),
                pinCode: editForm.pinCode.trim(),
                country: editForm.country.trim() || "India",
            };
            const updatedNotes = editForm.notes.trim();
            const updatedLoanFields = {
                loanAmount: amount,
                interestRate: rate,
                interestPeriod: editForm.interestPeriod,
                loanDuration: duration,
                repaymentType: editForm.repaymentType,
                calculationMethod: editForm.calculationMethod,
                startDate: editForm.startDate,
                paymentDueDate: editForm.paymentDueDate,
                status: editForm.status,
                monthlyEMI: calc.monthlyEMI,
                monthlyInterest: calc.monthlyInterest,
                totalInterest: calc.totalInterest,
                totalAmountPayable: calc.totalAmountPayable,
            };

            await setDoc(
                doc(db, "clients", client.id),
                {
                    personalInfo: updatedPersonalInfo,
                    address: updatedAddress,
                    ...updatedLoanFields,
                    notes: updatedNotes,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

            if (cachedClient) {
                updateCachedClient({
                    ...cachedClient,
                    personalInfo: updatedPersonalInfo,
                    address: updatedAddress,
                    ...updatedLoanFields,
                    notes: updatedNotes,
                });
            }

            setClient((prev) =>
                prev
                    ? {
                        ...prev,
                        personalInfo: updatedPersonalInfo,
                        address: updatedAddress,
                        ...updatedLoanFields,
                        notes: updatedNotes,
                    }
                    : null
            );
            await syncInstallmentsAfterLoanEdit(calc);
            setShowEditModal(false);
            setSuccessMsg("Client details updated successfully.");
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (err: unknown) {
            const error = err as FirestoreError;
            console.error("Failed to update client:", error);
            setErrorMsg(error?.message || "Failed to update client details.");
        } finally {
            setIsSavingEdit(false);
        }
    };

    const openPayModal = (p: InstallmentItem) => {
        if (!isAdmin) return;
        setPayModalPayment(p);
        setPayDate(new Date().toISOString().split("T")[0]);
        setPayAmount(p.installmentAmount);
        setPayMode("Cash");
        setPayRemarks("");
    };

    const handleConfirmPayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!payModalPayment || !client) return;
        setIsSubmittingPay(true);
        try {
            const payData = {
                clientId: client.clientId,
                installmentNumber: payModalPayment.installmentNumber,
                dueDate: payModalPayment.dueDate,
                principalAmount: payModalPayment.principalAmount,
                interestAmount: payModalPayment.interestAmount,
                installmentAmount: payModalPayment.installmentAmount,
                remainingBalance: payModalPayment.remainingBalance,
                status: "paid",
                paidDate: payDate,
                paidAmount: Number(payAmount),
                paymentMode: payMode,
                paymentRemarks: payRemarks.trim(),
                paidAt: new Date().toISOString(),
                paidBy: user?.email || "admin",
            };

            await setDoc(doc(db, "loan_payments", payModalPayment.id), payData, { merge: true });

            setPayments((prev) =>
                prev.map((item) =>
                    item.id === payModalPayment.id
                        ? {
                            ...item,
                            status: "paid",
                            paidDate: payDate,
                            paidAmount: Number(payAmount),
                            paymentMode: payMode,
                            paymentRemarks: payRemarks.trim(),
                        }
                        : item
                )
            );
            setPayModalPayment(null);
            setSuccessMsg(`Installment #${payModalPayment.installmentNumber} marked as paid successfully.`);
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (err) {
            console.error("Failed to record payment:", err);
            setErrorMsg("Failed to record payment. Please try again.");
        } finally {
            setIsSubmittingPay(false);
        }
    };

    const handleSaveLoanEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!client || isSavingLoanEdit) return;
        const amount = Number(editLoanAmount);
        const rate = Number(editInterestRate);
        const duration = Number(editLoanDuration);
        if (!amount || amount <= 0 || rate < 0 || !duration || duration <= 0) {
            setErrorMsg("Please enter valid loan amount, interest rate, and duration.");
            return;
        }
        setIsSavingLoanEdit(true);
        try {
            const calc = calculateLoan({
                amount,
                interestRate: rate,
                interestPeriod: editInterestPeriod,
                months: duration,
                calculationMethod: editCalculationMethod,
                repaymentType: editRepaymentType,
                startDate: client.startDate || undefined,
                paymentDueDate: client.paymentDueDate || undefined,
            });
            if (!calc) {
                setErrorMsg("Invalid loan calculation parameters.");
                return;
            }

            const updatedFields = {
                loanAmount: amount,
                interestRate: rate,
                interestPeriod: editInterestPeriod,
                loanDuration: duration,
                repaymentType: editRepaymentType,
                calculationMethod: editCalculationMethod,
                notes: editLoanNotes.trim(),
                monthlyEMI: calc.monthlyEMI,
                monthlyInterest: calc.monthlyInterest,
                totalInterest: calc.totalInterest,
                totalAmountPayable: calc.totalAmountPayable,
                updatedAt: new Date().toISOString(),
            };

            await setDoc(doc(db, "clients", client.id), updatedFields, { merge: true });

            if (cachedClient) {
                updateCachedClient({
                    ...cachedClient,
                    loanAmount: amount,
                    interestRate: rate,
                    interestPeriod: editInterestPeriod,
                    loanDuration: duration,
                    repaymentType: editRepaymentType,
                    calculationMethod: editCalculationMethod,
                    monthlyEMI: calc.monthlyEMI,
                    monthlyInterest: calc.monthlyInterest,
                    totalInterest: calc.totalInterest,
                    totalAmountPayable: calc.totalAmountPayable,
                });
            }

            await syncInstallmentsAfterLoanEdit(calc);
            setClient((prev) => (prev ? { ...prev, ...updatedFields } : null));
            setIsEditLoanOpen(false);
            setSuccessMsg("Loan breakdown updated successfully.");
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (err) {
            console.error("Failed to update loan:", err);
            setErrorMsg("Failed to update loan breakdown. Please try again.");
        } finally {
            setIsSavingLoanEdit(false);
        }
    };

    const handleSavePaymentEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editPayment || isSavingPaymentEdit) return;
        setIsSavingPaymentEdit(true);
        try {
            const updatedInstallment = {
                dueDate: editPayDueDate.trim(),
                principalAmount: Number(editPayPrincipal) || 0,
                interestAmount: Number(editPayInterest) || 0,
                installmentAmount: Number(editPayAmount) || 0,
                remainingBalance: Number(editPayBalance) || 0,
                updatedAt: new Date().toISOString(),
            };

            await setDoc(doc(db, "loan_payments", editPayment.id), updatedInstallment, { merge: true });

            setPayments((prev) =>
                prev.map((item) =>
                    item.id === editPayment.id ? { ...item, ...updatedInstallment } : item
                )
            );
            setEditPayment(null);
            setSuccessMsg(`Installment #${editPayment.installmentNumber} updated successfully.`);
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (err) {
            console.error("Failed to update installment:", err);
            setErrorMsg("Failed to update installment. Please try again.");
        } finally {
            setIsSavingPaymentEdit(false);
        }
    };

    const openRevertModal = (p: InstallmentItem) => {
        if (!isAdmin) return;
        setRevertModalPayment(p);
        setReversalReason("");
    };

    const handleConfirmRevert = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!revertModalPayment || !client) return;
        if (!reversalReason.trim()) {
            alert("Please enter a reason for marking this payment as pending.");
            return;
        }
        setIsSubmittingRevert(true);
        try {
            const revertData = {
                status: "pending",
                paidAmount: 0,
                paidDate: "",
                reversalReason: reversalReason.trim(),
                revertedAt: new Date().toISOString(),
                revertedBy: user?.email || "admin",
            };

            await setDoc(doc(db, "loan_payments", revertModalPayment.id), revertData, { merge: true });

            setPayments((prev) =>
                prev.map((item) =>
                    item.id === revertModalPayment.id
                        ? {
                            ...item,
                            status: "pending",
                            paidAmount: 0,
                            paidDate: undefined,
                            reversalReason: reversalReason.trim(),
                        }
                        : item
                )
            );
            setRevertModalPayment(null);
            setSuccessMsg(`Installment #${revertModalPayment.installmentNumber} reverted to pending.`);
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (err) {
            console.error("Failed to revert payment:", err);
            setErrorMsg("Failed to revert payment status. Please try again.");
        } finally {
            setIsSubmittingRevert(false);
        }
    };

    if ((authLoading || loading) && !client) {
        return (
            <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
                <Sidebar />
                <div className="flex-1 flex flex-col min-w-0">
                    <main className="p-6 sm:p-10 space-y-6 flex-1 w-full max-w-[1400px] mx-auto animate-pulse">
                        <div className="h-6 w-48 bg-slate-200 rounded"></div>
                        <div className="flex items-center gap-4 border-b border-slate-200 pb-5">
                            <div className="h-14 w-14 rounded-2xl bg-slate-200"></div>
                            <div className="space-y-2">
                                <div className="h-7 w-56 bg-slate-200 rounded"></div>
                                <div className="h-4 w-40 bg-slate-100 rounded"></div>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <div className="h-48 rounded-2xl bg-slate-200"></div>
                            <div className="h-48 rounded-2xl bg-slate-200"></div>
                        </div>
                        <div className="h-40 rounded-2xl bg-slate-200"></div>
                    </main>
                </div>
            </div>
        );
    }

    if (!user || (!isAdmin && !isViewer)) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4 text-center">
                <div className="max-w-md rounded-2xl bg-white p-8 border border-slate-200 shadow-xl space-y-4">

                    <h2 className="text-xl font-bold text-red-600">Access Restricted</h2>
                    <p className="text-xs text-slate-600">Only authorized users can view client details.</p>
                    <Link
                        href="/login"
                        className="inline-block px-5 py-2 rounded-xl bg-[#0545F0] text-white text-xs font-bold"
                    >
                        Go to Login
                    </Link>
                </div>
            </div>
        );
    }

    if (!client) {
        return (
            <div className="min-h-screen flex bg-[#FAFAFA]">
                <Sidebar />
                <main className="p-8 flex-1 flex flex-col items-center justify-center text-center">

                    <h2 className="text-xl font-bold text-slate-800">Client Not Found</h2>
                    <p className="text-xs text-slate-500 mt-1 mb-4">No record found with ID: {id}</p>
                    <Link
                        href="/client"
                        className="px-4 py-2 rounded-xl bg-[#0B1528] text-white text-xs font-bold"
                    >
                        Back to Clients
                    </Link>
                </main>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0">
                <main className="p-6 sm:p-10 space-y-6 flex-1 w-full max-w-[1400px] mx-auto">
                    {/* Top Navigation Bar */}
                    <div className="flex items-center justify-between">
                        <Link
                            href="/client"
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-black hover:bg-slate-800 text-white text-xs font-semibold shadow-2xs transition-colors"
                        >
                            ← Back to Clients
                        </Link>

                    </div>

                    {/* Page Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
                        <div className="flex items-center gap-4">
                            <div className="h-14 w-14 rounded-2xl bg-[#0B1528] text-white flex items-center justify-center font-black text-xl shadow-xs">
                                {client.personalInfo.fullName.charAt(0).toUpperCase()}
                            </div>
                            <div>
                                <div className="flex items-center gap-3">
                                    <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                                        {client.personalInfo.fullName}
                                    </h1>

                                </div>

                            </div>
                        </div>

                        {/* Actions: Status Toggle & Delete Button */}
                        <div className="flex items-center gap-3 self-start sm:self-auto">
                            {/* Status Toggle Switch: Active / Inactive */}
                            <div className="flex items-center gap-2.5 bg-white border border-slate-200 px-3.5 py-2 rounded-xl shadow-2xs">
                                <span className="text-xs font-bold text-slate-700">Status</span>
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
                                <span
                                    className={`text-xs font-extrabold tracking-wide ${isActiveStatus ? "text-emerald-600" : "text-red-500"
                                        }`}
                                >
                                    {isActiveStatus ? "ACTIVE" : "INACTIVE"}
                                </span>
                            </div>

                        </div>
                    </div>

                    {/* Notifications */}
                    {errorMsg && (
                        <div className="rounded-xl bg-red-50 p-4 border border-red-200 text-xs text-red-800">
                            {errorMsg}
                        </div>
                    )}
                    {successMsg && (
                        <div className="rounded-xl bg-emerald-50 p-4 border border-emerald-200 text-xs text-emerald-800">
                            {successMsg}
                        </div>
                    )}

                    {/* Personal & Address Info Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Personal Info */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                            <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2">
                                Personal Information
                            </h2>
                            <div className="grid grid-cols-2 gap-4 text-xs">
                                <div>
                                    <span className="text-slate-500">Full Name</span>
                                    <div className="font-bold text-slate-900 text-sm mt-0.5">{client.personalInfo.fullName}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Mobile Number</span>
                                    <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">{client.personalInfo.mobileNumber}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Email Address</span>
                                    <div className="font-mono text-slate-800 text-xs mt-0.5">{client.personalInfo.email || "—"}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Gender</span>
                                    <div className="capitalize font-semibold text-slate-800 text-xs mt-0.5">{client.personalInfo.gender}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Date of Birth</span>
                                    <div className="font-mono text-slate-800 text-xs mt-0.5">{client.personalInfo.dateOfBirth || "—"}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Occupation</span>
                                    <div className="capitalize font-semibold text-slate-800 text-xs mt-0.5">{client.personalInfo.occupation}</div>
                                </div>
                            </div>
                        </div>

                        {/* Address Info */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <h2 className="text-base font-bold text-slate-900">
                                    Residential Address
                                </h2>
                                <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-md border border-slate-200">
                                    {client.clientId}
                                </span>
                            </div>
                            <div className="grid grid-cols-2 gap-4 text-xs">
                                <div className="col-span-2">
                                    <span className="text-slate-500">Street Address</span>
                                    <div className="font-semibold text-slate-900 text-sm mt-0.5">{client.address.street || "—"}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">City</span>
                                    <div className="font-bold text-slate-800 text-sm mt-0.5">{client.address.city}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">State</span>
                                    <div className="font-bold text-slate-800 text-sm mt-0.5">{client.address.state}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Pin Code</span>
                                    <div className="font-mono font-bold text-slate-800 text-sm mt-0.5">{client.address.pinCode}</div>
                                </div>
                                <div>
                                    <span className="text-slate-500">Country</span>
                                    <div className="font-semibold text-slate-800 text-sm mt-0.5">{client.address.country}</div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Financial Summary Highlight Card */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-slate-900 shadow-2xs space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                            <div>
                                <span className="text-xs font-mono uppercase text-[#0545F0] font-bold tracking-wider">
                                    Loan Summary
                                </span>
                                <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                                    {client.repaymentType === "monthly_interest"
                                        ? "Monthly Interest Loan Summary"
                                        : "EMI Loan Breakdown"}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {client.repaymentType === "monthly_interest"
                                        ? "Borrower har month sirf interest pay karega. Principal alag se repay hoga."
                                        : "Borrower har month principal + interest reducing balance EMI pay karega."}
                                </p>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                {client.repaymentType === "monthly_interest" ? (
                                    <span className="px-3 py-1 rounded-full text-xs font-bold uppercase bg-purple-100 text-purple-700 border border-purple-200">
                                        Monthly Interest Loan
                                    </span>
                                ) : (
                                    <span className="px-3 py-1 rounded-full text-xs font-bold uppercase bg-blue-100 text-[#0545F0] border border-blue-200">
                                        EMI Loan
                                    </span>
                                )}
                                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-slate-50 text-slate-700 border border-slate-200">
                                    {client.interestRate}% {client.interestPeriod || "Monthly"} · {client.loanDuration} Months
                                </span>
                                {isAdmin && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditLoanAmount(String(client.loanAmount || 0));
                                            setEditInterestRate(String(client.interestRate || 0));
                                            setEditInterestPeriod(client.interestPeriod === "yearly" ? "yearly" : "monthly");
                                            setEditLoanDuration(String(client.loanDuration || 1));
                                            const repType = client.repaymentType === "monthly_interest" ? "monthly_interest" : "emi";
                                            setEditRepaymentType(repType);
                                            setEditCalculationMethod(
                                                (client.calculationMethod as CalculationMethod) ||
                                                (repType === "monthly_interest" ? "fixed_monthly" : "reducing_balance")
                                            );
                                            setEditLoanNotes(client.notes || "");
                                            setErrorMsg("");
                                            setIsEditLoanOpen(true);
                                        }}
                                        className="px-3 py-1 rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
                                    >
                                        Edit Loan
                                    </button>
                                )}
                            </div>
                        </div>

                        {client.repaymentType === "monthly_interest" ? (
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1">
                                    <div className="text-[10px] text-blue-800 uppercase tracking-wider font-sans font-bold">Outstanding Principal</div>
                                    <div className="text-lg font-black text-blue-700 font-mono">{formatINR(client.outstandingPrincipal ?? client.loanAmount)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200/80 space-y-1">
                                    <div className="text-[10px] text-purple-800 uppercase tracking-wider font-sans font-bold">Monthly Interest Due</div>
                                    <div className="text-lg font-black text-purple-700 font-mono">{formatINR(client.monthlyInterest)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-1">
                                    <div className="text-[10px] text-amber-800 uppercase tracking-wider font-sans font-bold">Projected Interest ({client.loanDuration}m)</div>
                                    <div className="text-base font-extrabold text-amber-700 font-mono">{formatINR(client.totalInterest)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-sans font-bold">Principal Return</div>
                                    <div className="text-base font-extrabold text-slate-900 font-mono">{formatINR(client.loanAmount)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800 space-y-1">
                                    <div className="text-[10px] text-slate-300 uppercase tracking-wider font-sans font-bold">Total Settlement</div>
                                    <div className="text-base font-black text-white font-mono">{formatINR(client.totalAmountPayable)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-sans font-bold">Remaining Balance</div>
                                    <div className="text-base font-extrabold text-slate-900 font-mono">{formatINR(client.remainingBalance)}</div>
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-sans font-bold">Principal Amount</div>
                                    <div className="text-base font-extrabold text-slate-900 font-mono">{formatINR(client.loanAmount)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                                    <div className="text-[10px] text-emerald-800 uppercase tracking-wider font-sans font-bold">Monthly EMI</div>
                                    <div className="text-lg font-black text-emerald-700 font-mono">{formatINR(client.monthlyEMI)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-1">
                                    <div className="text-[10px] text-amber-800 uppercase tracking-wider font-sans font-bold">Monthly Interest (M1)</div>
                                    <div className="text-base font-extrabold text-amber-700 font-mono">{formatINR(client.monthlyInterest)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-1">
                                    <div className="text-[10px] text-amber-800 uppercase tracking-wider font-sans font-bold">Total Interest</div>
                                    <div className="text-base font-extrabold text-amber-700 font-mono">{formatINR(client.totalInterest)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800 space-y-1">
                                    <div className="text-[10px] text-slate-300 uppercase tracking-wider font-sans font-bold">Total Amount Payable</div>
                                    <div className="text-base font-black text-white font-mono">{formatINR(client.totalAmountPayable)}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-sans font-bold">Remaining Balance</div>
                                    <div className="text-base font-extrabold text-slate-900 font-mono">{formatINR(client.remainingBalance)}</div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Installments Schedule Table */}
                    {payments.length > 0 && (
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden p-6 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                                <div>
                                    <h2 className="text-base font-bold text-slate-900">
                                        {client.repaymentType === "monthly_interest" ? "Monthly Interest Payment Schedule" : "Monthly EMI Payment Schedule"}
                                    </h2>
                                    {client.notes && (
                                        <div className="text-xs text-slate-500 mt-0.5">
                                            Note: <span className="font-semibold text-slate-700">{client.notes}</span>
                                        </div>
                                    )}
                                </div>

                                {/* Filter Tabs: Pending (Default / Hide Paid), Paid, All */}
                                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start sm:self-auto text-xs">
                                    <button
                                        type="button"
                                        onClick={() => setPaymentFilter("pending")}
                                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${paymentFilter === "pending"
                                            ? "bg-white text-slate-900 shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                            }`}
                                    >
                                        Pending ({pendingCount})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPaymentFilter("paid")}
                                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${paymentFilter === "paid"
                                            ? "bg-white text-emerald-800 shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                            }`}
                                    >
                                        Paid ({paidCount})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPaymentFilter("all")}
                                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${paymentFilter === "all"
                                            ? "bg-white text-slate-900 shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                            }`}
                                    >
                                        All ({payments.length})
                                    </button>
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs sm:text-sm">
                                    <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                                        <tr>
                                            <th className="py-3 px-4">#</th>
                                            <th className="py-3 px-4">DUE DATE</th>
                                            <th className="py-3 px-4">PRINCIPAL</th>
                                            <th className="py-3 px-4">INTEREST</th>
                                            <th className="py-3 px-4">
                                                {client.repaymentType === "monthly_interest" ? "INTEREST DUE" : "EMI AMOUNT"}
                                            </th>
                                            <th className="py-3 px-4">
                                                {client.repaymentType === "monthly_interest" ? "OUTSTANDING PRINCIPAL" : "REMAINING BALANCE"}
                                            </th>
                                            <th className="py-3 px-4">STATUS</th>
                                            {isAdmin && <th className="py-3 px-4 text-right">ACTION</th>}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {displayedPayments.length === 0 ? (
                                            <tr>
                                                <td colSpan={isAdmin ? 8 : 7} className="py-12 text-center text-slate-500">
                                                    {paymentFilter === "pending" ? (
                                                        <div className="space-y-2">
                                                            <div className="text-sm font-bold text-emerald-700">All installments have been paid!</div>
                                                            <button
                                                                type="button"
                                                                onClick={() => setPaymentFilter("paid")}
                                                                className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                                                            >
                                                                View Paid Installments ({paidCount})
                                                            </button>
                                                        </div>
                                                    ) : paymentFilter === "paid" ? (
                                                        <div className="text-xs text-slate-400">No paid installments yet.</div>
                                                    ) : (
                                                        <div className="text-xs text-slate-400">No installments found.</div>
                                                    )}
                                                </td>
                                            </tr>
                                        ) : (
                                            paginatedPayments.map((p) => {
                                                const isPaid = p.status === "paid";
                                                return (
                                                    <tr
                                                        key={p.id}
                                                        className={`transition-all ${isPaid
                                                            ? "bg-slate-50/70 opacity-60 hover:opacity-100"
                                                            : "hover:bg-slate-50"
                                                            }`}
                                                    >
                                                        <td className="py-3 px-4 font-bold text-slate-900 font-mono">
                                                            {p.installmentNumber}
                                                        </td>
                                                        <td className="py-3 px-4 font-mono text-slate-600">{p.dueDate}</td>
                                                        <td className="py-3 px-4 font-mono text-slate-700">
                                                            {client.repaymentType === "monthly_interest" && p.principalAmount === 0 ? (
                                                                <span className="text-slate-400 italic">₹0 (Interest Only)</span>
                                                            ) : (
                                                                formatINR(p.principalAmount)
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-4 font-mono text-amber-600">{formatINR(p.interestAmount)}</td>
                                                        <td className="py-3 px-4 font-mono font-bold text-slate-900">
                                                            <span className={client.repaymentType === "monthly_interest" ? "text-purple-700" : ""}>
                                                                {formatINR(p.installmentAmount)}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4 font-mono text-slate-700">
                                                            {formatINR(p.remainingBalance)}
                                                        </td>
                                                        <td className="py-3 px-4">
                                                            <div className="space-y-0.5">
                                                                <span
                                                                    className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${isPaid ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                                                                        }`}
                                                                >
                                                                    {p.status}
                                                                </span>
                                                                {isPaid && p.paidDate && (
                                                                    <div className="text-[10px] text-slate-500 font-mono">
                                                                        Paid: {p.paidDate}
                                                                    </div>
                                                                )}

                                                            </div>
                                                        </td>
                                                        {isAdmin && (
                                                            <td className="py-3 px-4 text-right">
                                                                <div className="inline-flex items-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setEditPayment(p);
                                                                            setEditPayDueDate(p.dueDate || "");
                                                                            setEditPayPrincipal(String(p.principalAmount ?? 0));
                                                                            setEditPayInterest(String(p.interestAmount ?? 0));
                                                                            setEditPayAmount(String(p.installmentAmount ?? 0));
                                                                            setEditPayBalance(String(p.remainingBalance ?? 0));
                                                                        }}
                                                                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 transition-all cursor-pointer"
                                                                    >
                                                                        Edit
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            if (isPaid) {
                                                                                openRevertModal(p);
                                                                            } else {
                                                                                openPayModal(p);
                                                                            }
                                                                        }}
                                                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${isPaid
                                                                            ? "bg-slate-100 text-slate-700 hover:bg-amber-50 hover:text-amber-800 border border-slate-200"
                                                                            : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                                                                            }`}
                                                                    >
                                                                        {isPaid ? "Mark Pending" : "Mark Paid"}
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        )}
                                                    </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            {displayedPayments.length > 0 && (
                                <div className="px-6 py-3 border-t border-slate-100 flex items-center justify-between bg-slate-50/50">
                                    <span className="text-xs text-slate-600 font-medium">
                                        Showing {(paymentPage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(paymentPage * ITEMS_PER_PAGE, displayedPayments.length)} of {displayedPayments.length} installments
                                    </span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            disabled={paymentPage <= 1}
                                            onClick={() => setPaymentPage((p) => Math.max(1, p - 1))}
                                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            Previous
                                        </button>
                                        <span className="text-xs font-bold text-slate-700 px-2">
                                            Page {paymentPage} of {totalPaymentPages}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={paymentPage >= totalPaymentPages}
                                            onClick={() => setPaymentPage((p) => Math.min(totalPaymentPages, p + 1))}
                                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            Next
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {isAdmin && (
                        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                            <button
                                type="button"
                                onClick={openEditModal}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-blue-200 bg-blue-50 text-black hover:bg-blue-100 font-bold text-xs transition-colors cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                </svg>
                                Edit
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowDeleteModal(true)}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 font-bold text-xs transition-colors cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                                Delete
                            </button>
                        </div>
                    )}
                </main>
            </div>

            {/* RECORD PAYMENT MODAL */}
            {payModalPayment && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
                    <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        {/* Header */}
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">
                                    Record Installment Payment
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Installment #{payModalPayment.installmentNumber} · Due: {payModalPayment.dueDate}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPayModalPayment(null)}
                                className="h-8 w-8 rounded-lg hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer text-sm font-bold"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Form */}
                        <form onSubmit={handleConfirmPayment} className="p-5 space-y-4">
                            {/* Summary Box */}
                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-3 text-xs">
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Amount Due
                                    </div>
                                    <div className="text-base font-black text-slate-900 font-mono mt-0.5">
                                        {formatINR(payModalPayment.installmentAmount)}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Client Name
                                    </div>
                                    <div className="text-xs font-bold text-slate-800 truncate mt-0.5">
                                        {client?.personalInfo.fullName}
                                    </div>
                                </div>
                            </div>

                            {/* Payment Date */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Payment Date *
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={payDate}
                                    onChange={(e) => setPayDate(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-mono font-bold text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                />
                            </div>

                            {/* Paid Amount */}
                            <div>
                                <div className="flex justify-between items-center mb-1.5">
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        Paid Amount (₹) *
                                    </label>
                                    <span className="text-xs font-mono font-bold text-emerald-700">
                                        {formatINR(payAmount)}
                                    </span>
                                </div>
                                <div className="relative">
                                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                                        ₹
                                    </span>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        step="0.01"
                                        placeholder="Enter paid amount"
                                        value={payAmount || ""}
                                        onChange={(e) => setPayAmount(Number(e.target.value))}
                                        onWheel={(e) => e.currentTarget.blur()}
                                        className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-[#0545F0] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                    />
                                </div>
                            </div>

                            {/* Payment Mode */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Payment Mode
                                </label>
                                <select
                                    value={payMode}
                                    onChange={(e) => setPayMode(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-[#0545F0] focus:outline-none cursor-pointer"
                                >
                                    <option value="Cash">Cash</option>
                                    <option value="UPI / GPay / PhonePe">UPI / GPay / PhonePe / Paytm</option>
                                    <option value="Bank Transfer">Bank Transfer / NEFT / IMPS</option>
                                    <option value="Cheque">Cheque</option>
                                </select>
                            </div>

                            {/* Remarks / Notes */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Remarks / Transaction Note (Optional)
                                </label>
                                <input
                                    type="text"
                                    placeholder="e.g. Received via GPay, Ref #123456"
                                    value={payRemarks}
                                    onChange={(e) => setPayRemarks(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                />
                            </div>

                            {/* Actions */}
                            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={() => setPayModalPayment(null)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmittingPay}
                                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                >
                                    {isSubmittingPay ? (
                                        <>
                                            <div className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                            <span>Recording...</span>
                                        </>
                                    ) : (
                                        <span>Confirm & Mark Paid</span>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* REVERT PAYMENT (REASON) MODAL */}
            {revertModalPayment && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
                    <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        {/* Header */}
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-amber-50/60">
                            <div>
                                <h3 className="text-base font-bold text-amber-950">
                                    Mark Payment as Pending
                                </h3>
                                <p className="text-xs text-amber-800 mt-0.5">
                                    Installment #{revertModalPayment.installmentNumber} · Current: Paid
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRevertModalPayment(null)}
                                className="h-8 w-8 rounded-lg hover:bg-amber-100 text-slate-500 flex items-center justify-center cursor-pointer text-sm font-bold"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Form */}
                        <form onSubmit={handleConfirmRevert} className="p-5 space-y-4">
                            {/* Alert Box */}
                            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-900 space-y-1">
                                <div className="font-bold">Kripya Reversal ka Reason Batayein:</div>
                                <p className="text-[11px] text-amber-800 leading-relaxed">
                                    Aap is installment payment ko wapas <strong>Pending</strong> mark kar rahe hain. Audit trail aur record keeping ke liye reason batana zaroori hai.
                                </p>
                            </div>

                            {/* Quick Reason Chips */}
                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                                    Quick Reason:
                                </label>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    {[
                                        "Wrong Entry / Galti se hua",
                                        "Payment Bounced / Cancelled",
                                        "Customer Refund Request",
                                        "Duplicate Entry",
                                    ].map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setReversalReason(preset)}
                                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-all ${reversalReason === preset
                                                ? "bg-amber-600 text-white border-amber-600"
                                                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                                }`}
                                        >
                                            {preset}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Reason Textarea */}
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Reason Description *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    placeholder="Enter reason why this payment is being reverted to pending..."
                                    value={reversalReason}
                                    onChange={(e) => setReversalReason(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                                />
                            </div>

                            {/* Actions */}
                            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={() => setRevertModalPayment(null)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmittingRevert || !reversalReason.trim()}
                                    className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                >
                                    {isSubmittingRevert ? (
                                        <>
                                            <div className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                            <span>Reverting...</span>
                                        </>
                                    ) : (
                                        <span>Confirm Revert to Pending</span>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {showDeleteModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
                    <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-center space-y-4 animate-in fade-in zoom-in-95 duration-150">
                        <div className="h-12 w-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto text-xl font-bold">
                            ✕
                        </div>

                        <div className="space-y-1">
                            <h3 className="text-lg font-bold text-slate-900">
                                Are you sure you want to delete this client?
                            </h3>
                            <p className="text-xs text-slate-500">
                                This will permanently delete all client records from the database.
                            </p>
                        </div>

                        {/* Client Summary Box */}
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-left text-xs space-y-2">
                            <div className="flex justify-between">
                                <span className="text-slate-500">Client Name:</span>
                                <span className="font-bold text-slate-900">{client.personalInfo.fullName}</span>
                            </div>

                            <div className="flex justify-between">
                                <span className="text-slate-500">Loan Amount:</span>
                                <span className="font-mono font-bold text-slate-900">{formatINR(client.loanAmount)}</span>
                            </div>

                        </div>


                        <div className="flex items-center gap-3 pt-2">
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setShowDeleteModal(false)}
                                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={handleDelete}
                                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2 shadow-xs"
                            >
                                {isDeleting ? (
                                    <>
                                        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                        <span>Deleting All Data...</span>
                                    </>
                                ) : (
                                    <span>Yes, Delete </span>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit Client Modal */}
            {showEditModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Edit Client Details</h3>
                                <p className="text-xs text-slate-500">Update personal information, address, loan details, status, and notes.</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowEditModal(false)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSaveEdit} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                                    <input
                                        type="text"
                                        required
                                        value={editForm.fullName}
                                        onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number *</label>
                                    <input
                                        type="text"
                                        required
                                        value={editForm.mobileNumber}
                                        onChange={(e) => setEditForm({ ...editForm, mobileNumber: e.target.value })}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                                    <input
                                        type="email"
                                        value={editForm.email}
                                        onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Occupation</label>
                                    <input
                                        type="text"
                                        value={editForm.occupation}
                                        onChange={(e) => setEditForm({ ...editForm, occupation: e.target.value })}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                                    <input
                                        type="date"
                                        value={editForm.dateOfBirth}
                                        onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                                    <select
                                        value={editForm.gender}
                                        onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none bg-white"
                                    >
                                        <option value="">Select Gender</option>
                                        <option value="Male">Male</option>
                                        <option value="Female">Female</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                            </div>

                            <div className="border-t border-slate-100 pt-4">
                                <h4 className="text-xs font-bold text-slate-800 mb-3">Address</h4>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Street</label>
                                        <input
                                            type="text"
                                            value={editForm.street}
                                            onChange={(e) => setEditForm({ ...editForm, street: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                                        <input
                                            type="text"
                                            value={editForm.city}
                                            onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                                        <input
                                            type="text"
                                            value={editForm.state}
                                            onChange={(e) => setEditForm({ ...editForm, state: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">PIN Code</label>
                                        <input
                                            type="text"
                                            value={editForm.pinCode}
                                            onChange={(e) => setEditForm({ ...editForm, pinCode: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Country</label>
                                        <input
                                            type="text"
                                            value={editForm.country}
                                            onChange={(e) => setEditForm({ ...editForm, country: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="border-t border-slate-100 pt-4">
                                <h4 className="text-xs font-bold text-slate-800 mb-3">Loan Details</h4>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Loan Amount (₹) *</label>
                                        <input
                                            type="number"
                                            min="1"
                                            required
                                            value={editForm.loanAmount}
                                            onChange={(e) => setEditForm({ ...editForm, loanAmount: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Interest Rate (%) *</label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            required
                                            value={editForm.interestRate}
                                            onChange={(e) => setEditForm({ ...editForm, interestRate: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Interest Period</label>
                                        <select
                                            value={editForm.interestPeriod}
                                            onChange={(e) => setEditForm({ ...editForm, interestPeriod: e.target.value as "monthly" | "yearly" })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none bg-white"
                                        >
                                            <option value="monthly">Monthly (%)</option>
                                            <option value="yearly">Yearly (%)</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Duration (Months) *</label>
                                        <input
                                            type="number"
                                            min="1"
                                            required
                                            value={editForm.loanDuration}
                                            onChange={(e) => setEditForm({ ...editForm, loanDuration: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Repayment Type</label>
                                        <select
                                            value={editForm.repaymentType}
                                            onChange={(e) => setEditForm({ ...editForm, repaymentType: e.target.value as "emi" | "monthly_interest" })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none bg-white"
                                        >
                                            <option value="emi">Monthly EMI</option>
                                            <option value="monthly_interest">Monthly Interest Only</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Calculation Method</label>
                                        <select
                                            value={editForm.calculationMethod}
                                            onChange={(e) => setEditForm({ ...editForm, calculationMethod: e.target.value as CalculationMethod })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none bg-white"
                                        >
                                            <option value="reducing_balance">Reducing Balance</option>
                                            <option value="flat_rate">Flat Rate</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date</label>
                                        <input
                                            type="date"
                                            value={editForm.startDate}
                                            onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Due Date</label>
                                        <input
                                            type="date"
                                            value={editForm.paymentDueDate}
                                            onChange={(e) => setEditForm({ ...editForm, paymentDueDate: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Account Status</label>
                                        <select
                                            value={editForm.status}
                                            onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none bg-white"
                                        >
                                            <option value="active">Active</option>
                                            <option value="inactive">Inactive</option>
                                            <option value="closed">Closed</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            <div className="border-t border-slate-100 pt-4">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                                <textarea
                                    rows={3}
                                    value={editForm.notes}
                                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0545F0] focus:outline-none"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    disabled={isSavingEdit}
                                    onClick={() => setShowEditModal(false)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingEdit}
                                    className="px-5 py-2 rounded-xl bg-[#0545F0] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-2 shadow-xs"
                                >
                                    {isSavingEdit ? (
                                        <>
                                            <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                            <span>Saving...</span>
                                        </>
                                    ) : (
                                        <span>Save Changes</span>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Edit Loan Breakdown Modal */}
            {isEditLoanOpen && client && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900">Edit Loan Breakdown</h3>
                            <button
                                type="button"
                                onClick={() => setIsEditLoanOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-sm font-bold cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleSaveLoanEdit} className="p-6 space-y-4">
                            {errorMsg && (
                                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700">
                                    {errorMsg}
                                </div>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Loan Amount (₹)</label>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={editLoanAmount}
                                        onChange={(e) => setEditLoanAmount(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Interest Rate (%)</label>
                                    <input
                                        type="number"
                                        required
                                        min="0"
                                        step="0.01"
                                        value={editInterestRate}
                                        onChange={(e) => setEditInterestRate(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Interest Period</label>
                                    <select
                                        value={editInterestPeriod}
                                        onChange={(e) => setEditInterestPeriod(e.target.value as "monthly" | "yearly")}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    >
                                        <option value="monthly">Monthly</option>
                                        <option value="yearly">Yearly</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Duration (Months)</label>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={editLoanDuration}
                                        onChange={(e) => setEditLoanDuration(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Repayment Type</label>
                                    <select
                                        value={editRepaymentType}
                                        onChange={(e) => {
                                            const nextType = e.target.value as "emi" | "monthly_interest";
                                            setEditRepaymentType(nextType);
                                            setEditCalculationMethod(
                                                nextType === "monthly_interest" ? "fixed_monthly" : "reducing_balance"
                                            );
                                        }}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    >
                                        <option value="emi">EMI Loan</option>
                                        <option value="monthly_interest">Monthly Interest Loan</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Calculation Method</label>
                                    <select
                                        value={editCalculationMethod}
                                        onChange={(e) => setEditCalculationMethod(e.target.value as CalculationMethod)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    >
                                        {editRepaymentType === "emi" ? (
                                            <>
                                                <option value="reducing_balance">Reducing Balance EMI</option>
                                                <option value="flat">Flat Rate EMI</option>
                                            </>
                                        ) : (
                                            <>
                                                <option value="fixed_monthly">Fixed Monthly Interest</option>
                                                <option value="daily">Daily Pro-rata Basis</option>
                                            </>
                                        )}
                                    </select>
                                </div>
                                {(() => {
                                    const preview = calculateLoan({
                                        amount: Number(editLoanAmount) || 0,
                                        interestRate: Number(editInterestRate) || 0,
                                        interestPeriod: editInterestPeriod,
                                        months: Number(editLoanDuration) || 0,
                                        calculationMethod: editCalculationMethod,
                                        repaymentType: editRepaymentType,
                                    });
                                    if (!preview) return null;
                                    return (
                                        <div className="sm:col-span-2 rounded-xl bg-slate-50 border border-slate-200 p-3 grid grid-cols-3 gap-2 text-center">
                                            <div>
                                                <div className="text-[10px] font-bold uppercase text-slate-500">
                                                    {editRepaymentType === "emi" ? "Monthly EMI" : "Monthly Interest"}
                                                </div>
                                                <div className="text-sm font-black font-mono text-[#0545F0]">
                                                    {formatINR(editRepaymentType === "emi" ? preview.monthlyEMI : preview.monthlyInterest)}
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-[10px] font-bold uppercase text-slate-500">Total Interest</div>
                                                <div className="text-sm font-bold font-mono text-amber-700">
                                                    {formatINR(preview.totalInterest)}
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-[10px] font-bold uppercase text-slate-500">Total Payable</div>
                                                <div className="text-sm font-black font-mono text-slate-900">
                                                    {formatINR(preview.totalAmountPayable)}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })()}
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Notes</label>
                                    <textarea
                                        rows={2}
                                        value={editLoanNotes}
                                        onChange={(e) => setEditLoanNotes(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsEditLoanOpen(false)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingLoanEdit}
                                    className="px-5 py-2 rounded-xl bg-[#0545F0] hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                                >
                                    {isSavingLoanEdit ? "Saving..." : "Save Loan"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Edit Installment Modal */}
            {editPayment && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900">
                                Edit Installment M{editPayment.installmentNumber}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setEditPayment(null)}
                                className="text-slate-400 hover:text-slate-600 text-sm font-bold cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleSavePaymentEdit} className="p-6 space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Due Date</label>
                                    <input
                                        type="date"
                                        required
                                        value={editPayDueDate}
                                        onChange={(e) => setEditPayDueDate(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Principal (₹)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={editPayPrincipal}
                                        onChange={(e) => setEditPayPrincipal(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Interest (₹)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={editPayInterest}
                                        onChange={(e) => setEditPayInterest(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">EMI / Due Amount (₹)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={editPayAmount}
                                        onChange={(e) => setEditPayAmount(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Remaining Balance (₹)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={editPayBalance}
                                        onChange={(e) => setEditPayBalance(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0545F0]"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setEditPayment(null)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingPaymentEdit}
                                    className="px-5 py-2 rounded-xl bg-[#0545F0] hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                                >
                                    {isSavingPaymentEdit ? "Saving..." : "Save Installment"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function ClientDetailPage() {
    return (
        <React.Suspense
            fallback={
                <div className="flex min-h-screen items-center justify-center bg-white text-slate-500">
                    <div className="flex items-center gap-3">
                        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0545F0] border-t-transparent" />
                        <span>Loading Client...</span>
                    </div>
                </div>
            }
        >
            <ClientDetailContent />
        </React.Suspense>
    );
}
