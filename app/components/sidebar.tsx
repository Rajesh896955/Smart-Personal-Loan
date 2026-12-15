"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

export default function Sidebar() {
    const pathname = usePathname();
    const router = useRouter();
    const { user, logout } = useAuth();

    const isAdmin = user?.role === "admin";

    const navItems = [
        {
            name: "Dashboard",
            href: "/admin",
            icon: (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                    />
                </svg>
            ),
        },
        {
            name: "Team Members",
            href: "/team-member",
            icon: (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
                    />
                </svg>
            ),
        },
        {
            name: "Client Loans",
            href: "/client",
            icon: (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"
                    />
                </svg>
            ),
        },
    ];

    return (
        <aside className="w-64 bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 sticky top-0 h-screen z-40 select-none overflow-y-auto">
            {/* Top Brand */}
            <div>
                <div className="h-16 sm:h-20 flex items-center px-6 border-b border-slate-100 gap-3">
                    <span className="h-9 w-9 rounded-xl bg-[#0545F0] text-white flex items-center justify-center font-black text-sm shadow-xs">
                        MI
                    </span>
                    <div>
                        <div className="font-extrabold text-sm text-slate-900 tracking-tight">
                            Money Invest
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono uppercase">
                            Management Portal
                        </div>
                    </div>
                </div>

                {/* Navigation Links */}
                <div className="p-4 space-y-1">
                    <div className="px-3 py-2 text-[10px] font-mono uppercase font-bold text-slate-400 tracking-wider">
                        Navigation
                    </div>
                    {navItems.map((item) => {
                        const isActive = pathname === item.href;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${isActive
                                    ? "bg-[#0545F0] text-white shadow-xs font-bold"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80"
                                    }`}
                            >
                                <span>{item.icon}</span>
                                <span>{item.name}</span>
                            </Link>
                        );
                    })}
                </div>
            </div>

            {/* User Info & Footer */}
            <div className="p-4 pb-8 border-t border-slate-100 space-y-3 bg-white">
                {user && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                        <div className="flex items-center justify-between">

                            <span
                                className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${isAdmin
                                    ? "bg-blue-50 text-[#0545F0] border border-blue-200"
                                    : "bg-amber-50 text-amber-800 border border-amber-200"
                                    }`}
                            >
                                {user.role}
                            </span>
                        </div>
                        <div className="font-semibold text-slate-900 truncate" title={user.email}>
                            {user.email}
                        </div>
                    </div>
                )}

                <button
                    onClick={() => {
                        logout();
                        router.push("/login");
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold transition-colors cursor-pointer border border-red-200"
                >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                        />
                    </svg>
                    Sign Out
                </button>
            </div>
        </aside>
    );
}