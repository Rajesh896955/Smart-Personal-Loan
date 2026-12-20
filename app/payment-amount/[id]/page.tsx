"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { doc, getDoc, Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Sidebar from "@/app/components/sidebar";
import { formatINR } from "@/utils/loanCalculator";
import type { PaidPaymentRecord } from "../page";

function normalizePaidDate(raw: unknown): { label: string; ms: number } {
    if (raw instanceof Timestamp) {
        const d = raw.toDate();
        return {
            label: d.toISOString().split("T")[0],
            ms: d.getTime(),
        };
    }
    if (typeof raw === "string" && raw.trim()) {
        const parsed = Date.parse(raw);
        return {
            label: raw.trim(),
            ms: Number.isNaN(parsed) ? 0 : parsed,
        };
    }
    return { label: "—", ms: 0 };
}

function PaymentDetailContent() {
    const params = useParams<{ id: string }>();
    const paymentId = params?.id;

    const [record, setRecord] = useState<PaidPaymentRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState("");

    useEffect(() => {
        if (!paymentId) return;
        let active = true;

        const fetchPaymentDetail = async () => {
            setLoading(true);
            setErrorMsg("");
            try {
                const docRef = doc(db, "payment_paid", paymentId);
                const docSnap = await getDoc(docRef);
                if (!active) return;

                if (!docSnap.exists()) {
                    setErrorMsg("Payment record not found.");
                    setRecord(null);
                    return;
                }

                const data = docSnap.data();
                const { label: paidDateLabel, ms: paidDateMs } = normalizePaidDate(data.paidDate);

                setRecord({
                    id: docSnap.id,
                    clientId: String(data.clientId || ""),
                    customerName: String(data.customerName || ""),
                    dueDate: String(data.dueDate || ""),
                    installmentAmount: Number(data.installmentAmount || 0),
                    installmentNumber: Number(data.installmentNumber || 0),
                    interestAmount: Number(data.interestAmount || 0),
                    paidAmount: Number(data.paidAmount || 0),
                    paidBy: String(data.paidBy || ""),
                    paidDate: paidDateLabel,
                    paidDateMs,
                    paymentMode: String(data.paymentMode || ""),
                    paymentRemarks: String(data.paymentRemarks || ""),
                    principalAmount: Number(data.principalAmount || 0),
                    remainingBalance: Number(data.remainingBalance || 0),
                    status: String(data.status || "paid"),
                });
            } catch (err) {
                console.error("Error fetching payment details:", err);
                if (active) {
                    setErrorMsg("Failed to load payment details.");
                }
            } finally {
                if (active) setLoading(false);
            }
        };

        fetchPaymentDetail();
        return () => {
            active = false;
        };
    }, [paymentId]);

    return (
        <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0">
                <main className="p-6 sm:p-10 space-y-6 flex-1 w-full max-w-[1400px] mx-auto">
                    {/* Top Navigation Bar */}
                    <div className="flex items-center justify-between">
                        <Link
                            href="/admin"
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-black hover:bg-slate-800 text-white text-xs font-semibold shadow-2xs transition-colors"
                        >
                            ← Back to Dashboard
                        </Link>
                    </div>

                    {loading ? (
                        <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-10 text-center text-xs text-slate-400">
                            Loading payment details...
                        </section>
                    ) : errorMsg ? (
                        <section className="rounded-xl bg-red-50 p-4 border border-red-200 text-xs font-medium text-red-800">
                            {errorMsg}
                        </section>
                    ) : record ? (
                        <>
                            {/* Page Header */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
                                <div className="flex items-center gap-4">
                                    <div className="h-14 w-14 rounded-2xl bg-[#0B1528] text-white flex items-center justify-center font-black text-xl shadow-xs">
                                        #{record.installmentNumber}
                                    </div>
                                    <div>
                                        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                                            Installment #{record.installmentNumber}
                                        </h1>
                                        <p className="text-xs text-slate-500 mt-1">
                                            Paid installment breakdown &amp; transaction details
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-3 self-start sm:self-auto">
                                    <div className="flex items-center gap-2.5 bg-white border border-slate-200 px-3.5 py-2 rounded-xl shadow-2xs">
                                        <span className="text-xs font-bold text-slate-700">Status</span>
                                        <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-700 border border-emerald-200">
                                            {record.status}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Financial Summary Highlight Card */}
                            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-slate-900 shadow-2xs space-y-6">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                                    <div>
                                        <span className="text-xs font-mono uppercase text-[#0545F0] font-bold tracking-wider">
                                            Payment Summary
                                        </span>
                                        <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                                            Amount &amp; Balance Breakdown
                                        </h2>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                                    <div className="bg-emerald-50/70 rounded-xl border border-emerald-200/80 p-4">
                                        <span className="text-xs text-emerald-700 font-semibold">Paid Amount</span>
                                        <div className="text-lg font-extrabold text-emerald-700 mt-1 font-mono">
                                            {formatINR(record.paidAmount)}
                                        </div>
                                    </div>
                                    <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4">
                                        <span className="text-xs text-slate-500 font-medium">Installment Amount</span>
                                        <div className="text-lg font-bold text-slate-900 mt-1 font-mono">
                                            {formatINR(record.installmentAmount)}
                                        </div>
                                    </div>
                                    <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4">
                                        <span className="text-xs text-slate-500 font-medium">Principal Amount</span>
                                        <div className="text-lg font-bold text-slate-900 mt-1 font-mono">
                                            {formatINR(record.principalAmount)}
                                        </div>
                                    </div>
                                    <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4">
                                        <span className="text-xs text-slate-500 font-medium">Interest Amount</span>
                                        <div className="text-lg font-bold text-slate-900 mt-1 font-mono">
                                            {formatINR(record.interestAmount)}
                                        </div>
                                    </div>
                                    <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4">
                                        <span className="text-xs text-slate-500 font-medium">Remaining Balance</span>
                                        <div className="text-lg font-bold text-slate-900 mt-1 font-mono">
                                            {formatINR(record.remainingBalance)}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Transaction & Client Info Grid */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                        <h3 className="text-base font-bold text-slate-900">
                                            Transaction Details
                                        </h3>
                                        {record.paymentMode && (
                                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-blue-100 text-[#0545F0] border border-blue-200">
                                                {record.paymentMode}
                                            </span>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-4 text-xs">
                                        <div>
                                            <span className="text-slate-500">Due Date</span>
                                            <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                                                {record.dueDate || "—"}
                                            </div>
                                        </div>
                                        <div>
                                            <span className="text-slate-500">Paid Date</span>
                                            <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                                                {record.paidDate || "—"}
                                            </div>
                                        </div>
                                        <div>
                                            <span className="text-slate-500">Payment Mode</span>
                                            <div className="capitalize font-bold text-slate-800 text-sm mt-0.5">
                                                {record.paymentMode || "—"}
                                            </div>
                                        </div>
                                        <div>
                                            <span className="text-slate-500">Paid By</span>
                                            <div className="font-semibold text-slate-800 text-sm mt-0.5">
                                                {record.paidBy || "—"}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                        <h3 className="text-base font-bold text-slate-900">
                                            Client &amp; Remarks
                                        </h3>
                                        {record.clientId && (
                                            <Link
                                                href={`/client/${record.clientId}`}
                                                className="font-mono text-xs font-bold text-[#0545F0] bg-blue-50 hover:bg-blue-100 px-2.5 py-0.5 rounded-md border border-blue-200 transition-colors"
                                            >
                                                View Client →
                                            </Link>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 gap-4 text-xs">
                                        <div>
                                            <span className="text-slate-500">Client ID</span>
                                            <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                                                {record.clientId ? (
                                                    <Link
                                                        href={`/client/${record.clientId}`}
                                                        className="text-[#0545F0] hover:underline"
                                                    >
                                                        {record.clientId}
                                                    </Link>
                                                ) : (
                                                    "—"
                                                )}
                                            </div>
                                        </div>
                                        <div>
                                            <span className="text-slate-500">Payment Remarks</span>
                                            <div className="font-semibold text-slate-800 text-sm mt-0.5">
                                                {record.paymentRemarks || "—"}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </>
                    ) : null}
                </main>
            </div>
        </div>
    );
}

export default function PaymentDetailPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
                    <div className="flex-1 flex flex-col min-w-0">
                        <main className="p-6 sm:p-10 space-y-6 flex-1 w-full max-w-[1400px] mx-auto">
                            <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-10 text-center text-xs text-slate-400">
                                Loading payment details...
                            </section>
                        </main>
                    </div>
                </div>
            }
        >
            <PaymentDetailContent />
        </Suspense>
    );
}
