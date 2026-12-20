"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    collection,
    getDocs,
    query,
    where,
    Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Sidebar from "@/app/components/sidebar";
import { formatINR } from "@/utils/loanCalculator";

export interface PaidPaymentRecord {
    id: string;
    clientId: string;
    customerName: string;
    dueDate: string;
    installmentAmount: number;
    installmentNumber: number;
    interestAmount: number;
    paidAmount: number;
    paidBy: string;
    paidDate: string;
    paidDateMs: number;
    paymentMode: string;
    paymentRemarks: string;
    principalAmount: number;
    remainingBalance: number;
    status: string;
}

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

function getDateRangeBounds(
    filter: string,
    customStartDate?: string,
    customEndDate?: string
): { startMs: number | null; endMs: number | null } {
    const now = new Date();
    const startOfDay = (d: Date) =>
        new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    const endOfDay = (d: Date) =>
        new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

    switch (filter) {
        case "today":
            return { startMs: startOfDay(now), endMs: endOfDay(now) };
        case "yesterday": {
            const y = new Date(now);
            y.setDate(y.getDate() - 1);
            return { startMs: startOfDay(y), endMs: endOfDay(y) };
        }
        case "tomorrow": {
            const t = new Date(now);
            t.setDate(t.getDate() + 1);
            return { startMs: startOfDay(t), endMs: endOfDay(t) };
        }
        case "this_week": {
            const day = now.getDay();
            const diffToMonday = day === 0 ? -6 : 1 - day;
            const s = new Date(now);
            s.setDate(now.getDate() + diffToMonday);
            const e = new Date(s);
            e.setDate(s.getDate() + 6);
            return { startMs: startOfDay(s), endMs: endOfDay(e) };
        }
        case "last_week": {
            const day = now.getDay();
            const diffToMonday = day === 0 ? -6 : 1 - day;
            const s = new Date(now);
            s.setDate(now.getDate() + diffToMonday - 7);
            const e = new Date(s);
            e.setDate(s.getDate() + 6);
            return { startMs: startOfDay(s), endMs: endOfDay(e) };
        }
        case "this_month":
            return {
                startMs: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime(),
                endMs: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime(),
            };
        case "last_month":
            return {
                startMs: new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0).getTime(),
                endMs: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime(),
            };
        case "this_year":
            return {
                startMs: new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0).getTime(),
                endMs: new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999).getTime(),
            };
        case "last_year":
            return {
                startMs: new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0).getTime(),
                endMs: new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999).getTime(),
            };
        case "custom":
            return {
                startMs: customStartDate ? startOfDay(new Date(customStartDate)) : null,
                endMs: customEndDate ? endOfDay(new Date(customEndDate)) : null,
            };
        default:
            return { startMs: null, endMs: null };
    }
}

export interface PaymentAmountSectionProps {
    externalDateFilter?: string;
    customStartDate?: string;
    customEndDate?: string;
}

export function PaymentAmountSection({
    externalDateFilter,
    customStartDate,
    customEndDate,
}: PaymentAmountSectionProps = {}) {
    const [records, setRecords] = useState<PaidPaymentRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState("");
    const [searchQuery, setSearchQuery] = useState("");
    const [dateFilter, setDateFilter] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    useEffect(() => {
        let active = true;
        const fetchPaidPayments = async () => {
            setLoading(true);
            setErrorMsg("");
            try {
                const q = query(
                    collection(db, "payment_paid"),
                    where("status", "==", "paid")
                );
                const snapshot = await getDocs(q);
                const items: PaidPaymentRecord[] = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    const { label: paidDateLabel, ms: paidDateMs } = normalizePaidDate(data.paidDate);
                    return {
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
                    };
                });

                items.sort((a, b) => b.paidDateMs - a.paidDateMs);
                if (active) {
                    setRecords(items);
                }
            } catch (err) {
                console.error("Failed to fetch payment_paid:", err);
                if (active) {
                    setErrorMsg("Failed to load paid payments.");
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        fetchPaidPayments();
        return () => {
            active = false;
        };
    }, []);

    const filteredRecords = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const { startMs, endMs } = externalDateFilter
            ? getDateRangeBounds(externalDateFilter, customStartDate, customEndDate)
            : { startMs: null, endMs: null };

        return records.filter((item) => {
            const matchesQuery =
                !q ||
                item.clientId.toLowerCase().includes(q) ||
                item.customerName.toLowerCase().includes(q) ||
                item.paidBy.toLowerCase().includes(q) ||
                item.paymentMode.toLowerCase().includes(q);
            const matchesDate = !dateFilter || item.paidDate === dateFilter;
            const matchesExternalDate =
                !externalDateFilter ||
                (item.paidDateMs > 0 &&
                    (startMs === null || item.paidDateMs >= startMs) &&
                    (endMs === null || item.paidDateMs <= endMs));
            return matchesQuery && matchesDate && matchesExternalDate;
        });
    }, [records, searchQuery, dateFilter, externalDateFilter, customStartDate, customEndDate]);

    const totalPaidAmount = useMemo(
        () => filteredRecords.reduce((sum, item) => sum + item.paidAmount, 0),
        [filteredRecords]
    );

    const totalPages = Math.max(1, Math.ceil(filteredRecords.length / itemsPerPage));
    const safePage = Math.min(currentPage, totalPages);

    const paginatedRecords = useMemo(() => {
        const start = (safePage - 1) * itemsPerPage;
        return filteredRecords.slice(start, start + itemsPerPage);
    }, [filteredRecords, safePage, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, dateFilter, externalDateFilter, customStartDate, customEndDate]);

    return (
        <section className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <form
                    onSubmit={(e) => e.preventDefault()}
                    className="flex items-center gap-2 w-full sm:w-auto"
                >
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by client, paid by, mode..."
                        className="w-full sm:w-64 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
                    />
                    <button
                        type="submit"
                        className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        Search
                    </button>
                </form>

                <h2 className="text-lg font-extrabold text-slate-900 text-right">
                    Received Payments
                </h2>
            </div>

            {errorMsg && (
                <div className="m-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-700">
                    {errorMsg}
                </div>
            )}

            <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-3 px-4">Inst #</th>
                            <th className="py-3 px-4">Customer</th>
                            <th className="py-3 px-4">Due Date</th>
                            <th className="py-3 px-4">Paid Date</th>
                            <th className="py-3 px-4">Paid Amount</th>
                            <th className="py-3 px-4">Mode</th>
                            <th className="py-3 px-4">Paid By</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                        {loading ? (
                            <tr>
                                <td colSpan={9} className="py-8 text-center text-slate-400">
                                    Loading paid payments...
                                </td>
                            </tr>
                        ) : filteredRecords.length === 0 ? (
                            <tr>
                                <td colSpan={9} className="py-8 text-center text-slate-400">
                                    No paid payments found.
                                </td>
                            </tr>
                        ) : (
                            paginatedRecords.map((item) => (
                                <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                                    <td className="py-3 px-4 font-medium">#{item.installmentNumber}</td>
                                    <td className="py-3 px-4 font-medium text-slate-900">{item.customerName || "—"}</td>
                                    <td className="py-3 px-4">{item.dueDate || "—"}</td>
                                    <td className="py-3 px-4 font-medium text-slate-900">{item.paidDate}</td>
                                    <td className="py-3 px-4 font-bold text-emerald-700">
                                        {formatINR(item.paidAmount)}
                                    </td>
                                    <td className="py-3 px-4">{item.paymentMode || "—"}</td>
                                    <td className="py-3 px-4 text-slate-500">{item.paidBy || "—"}</td>
                                    <td className="py-3 px-4">
                                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                                            {item.status}
                                        </span>
                                    </td>
                                    <td className="py-3 px-4">
                                        <Link
                                            href={`/payment-amount/${item.id}`}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold text-xs transition-colors"
                                        >
                                            <svg
                                                xmlns="http://www.w3.org/2000/svg"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                className="w-3.5 h-3.5"
                                            >
                                                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                                                <circle cx="12" cy="12" r="3" />
                                            </svg>
                                            View
                                        </Link>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {!loading && filteredRecords.length > 0 && (
                <div className="px-5 py-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 items-center gap-3 text-xs text-slate-600">
                    <div className="text-center sm:text-left">
                        Showing{" "}
                        <span className="font-semibold text-slate-900">
                            {(safePage - 1) * itemsPerPage + 1}
                        </span>{" "}
                        to{" "}
                        <span className="font-semibold text-slate-900">
                            {Math.min(safePage * itemsPerPage, filteredRecords.length)}
                        </span>{" "}
                        of{" "}
                        <span className="font-semibold text-slate-900">
                            {filteredRecords.length}
                        </span>{" "}
                        entries
                    </div>
                    <div className="flex items-center justify-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            disabled={safePage === 1}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        >
                            Previous
                        </button>
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setCurrentPage(page)}
                                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                                    page === safePage
                                        ? "bg-slate-900 text-white"
                                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                            >
                                {page}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            disabled={safePage === totalPages}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
}

export default function PaymentAmountPage() {
    return (
        <div className="min-h-screen flex bg-[#FAFAFA] text-slate-900 font-sans">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0">
                <main className="px-6 sm:px-10 pt-3 sm:pt-4 pb-6 sm:pb-10 space-y-6 flex-1 w-full max-w-[1600px] mx-auto">
                    <PaymentAmountSection />
                </main>
            </div>
        </div>
    );
}
