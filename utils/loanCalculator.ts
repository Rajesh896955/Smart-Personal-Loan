export type RepaymentType = "emi" | "monthly_interest";
export type InterestPeriod = "monthly" | "yearly";
export type CalculationMethod = "reducing_balance" | "flat" | "fixed_monthly" | "daily";

export interface LoanScheduleItem {
    month: number;
    dueDate?: string;
    openingBalance: number;
    principal: number;
    interest: number;
    emi: number;
    remainingBalance: number;
    type?: "installment" | "interest_only" | "principal_settlement";
    notes?: string;
}

export interface LoanCalculationParams {
    amount: number;
    interestRate: number; // e.g. 6 (6% per month or per year depending on interestPeriod)
    interestPeriod?: InterestPeriod; // default "monthly"
    repaymentType?: RepaymentType; // default "emi"
    calculationMethod?: CalculationMethod; // default "reducing_balance" for emi, "fixed_monthly" for monthly_interest
    months?: number; // duration in months (e.g. 8)
    startDate?: Date | string;
    paymentDueDate?: Date | string;
}

export interface LoanCalculationResult {
    principalAmount: number;
    interestRate: number;
    interestPeriod: InterestPeriod;
    repaymentType: RepaymentType;
    calculationMethod: CalculationMethod;
    monthlyRate: number; // Effective monthly rate percentage
    durationMonths: number;
    monthlyEMI: number; // For EMI: monthly EMI (₹1,610.36); For Monthly Interest: monthly interest (₹600.00)
    monthlyInterest: number; // Monthly interest due
    totalInterest: number; // Total interest over duration
    totalPayment: number; // Total amount paid
    totalAmountPayable: number;
    remainingBalance: number;
    outstandingPrincipal: number;
    schedule: LoanScheduleItem[];
}

/**
 * Calculates loan schedule & payments for both:
 * 1. Option 1: EMI Loan (Fixed duration, principal + interest each month)
 *    - Reducing Balance (default): EMI = P*r*(1+r)^n / ((1+r)^n - 1)
 *    - Flat Interest: Total interest = P * r * n, EMI = (P + Total Interest) / n
 * 2. Option 2: Monthly Interest Loan (Flexible duration, interest only each month)
 *    - Fixed Monthly (default): Monthly Interest = P * r, Principal repaid separately
 *    - Daily Basis: Pro-rata daily calculation based on month length
 */
export function calculateLoan({
    amount,
    interestRate,
    interestPeriod = "monthly",
    repaymentType = "emi",
    calculationMethod,
    months = 6,
    startDate,
    paymentDueDate,
}: LoanCalculationParams): LoanCalculationResult | null {
    const principal = Number(amount);
    const rawRate = Number(interestRate);
    const duration = Math.max(1, Math.floor(Number(months) || 1));

    if (principal <= 0 || rawRate < 0) {
        return null;
    }

    // Convert to effective monthly rate (decimal)
    // If interestPeriod is "yearly", monthly rate = (annual rate / 12) / 100
    // If interestPeriod is "monthly", monthly rate = monthly rate / 100
    const monthlyRateDecimal =
        interestPeriod === "yearly" ? rawRate / 12 / 100 : rawRate / 100;
    const effectiveMonthlyPercent = monthlyRateDecimal * 100;

    // Resolve default calculation method
    const method: CalculationMethod =
        calculationMethod ||
        (repaymentType === "monthly_interest" ? "fixed_monthly" : "reducing_balance");

    const schedule: LoanScheduleItem[] = [];
    const baseDate = startDate ? new Date(startDate) : new Date();

    const formatDueDate = (monthOffset: number): string => {
        const due = new Date(baseDate);
        if (paymentDueDate) {
            const specificDue = new Date(paymentDueDate);
            due.setDate(specificDue.getDate());
        }
        due.setMonth(due.getMonth() + monthOffset);
        const day = String(due.getDate()).padStart(2, "0");
        const monthNum = String(due.getMonth() + 1).padStart(2, "0");
        const year = due.getFullYear();
        return `${day}/${monthNum}/${year}`;
    };

    if (repaymentType === "monthly_interest") {
        // ==========================================
        // OPTION 2: MONTHLY INTEREST LOAN
        // User pays only interest every month.
        // Principal stays pending until separately repaid.
        // Example: ₹10,000 @ 6%/month -> Monthly interest = ₹600.
        // Over 8 months = ₹4,800 interest. Principal = ₹10,000. Total = ₹14,800.
        // ==========================================
        const fixedMonthlyInterest = principal * monthlyRateDecimal;

        for (let month = 1; month <= duration; month++) {
            let monthInterest = fixedMonthlyInterest;

            if (method === "daily") {
                // Calculate days in this specific month for accurate daily pro-rata
                const monthDate = new Date(baseDate);
                monthDate.setMonth(monthDate.getMonth() + month);
                const daysInMonth = new Date(
                    monthDate.getFullYear(),
                    monthDate.getMonth() + 1,
                    0
                ).getDate();
                // Daily rate = (monthlyRateDecimal * 12) / 365
                const dailyRate = (monthlyRateDecimal * 12) / 365;
                monthInterest = principal * dailyRate * daysInMonth;
            }

            const roundedInterest = Number(monthInterest.toFixed(2));

            schedule.push({
                month,
                dueDate: formatDueDate(month),
                openingBalance: principal,
                principal: 0,
                interest: roundedInterest,
                emi: roundedInterest,
                remainingBalance: principal, // Principal remains outstanding
                type: "interest_only",
                notes: "Monthly Interest Only",
            });
        }

        const totalInterest = schedule.reduce((sum, item) => sum + item.interest, 0);
        const totalAmountPayable = principal + totalInterest;

        return {
            principalAmount: principal,
            interestRate: rawRate,
            interestPeriod,
            repaymentType: "monthly_interest",
            calculationMethod: method,
            monthlyRate: Number(effectiveMonthlyPercent.toFixed(4)),
            durationMonths: duration,
            monthlyEMI: Number(fixedMonthlyInterest.toFixed(2)),
            monthlyInterest: Number(fixedMonthlyInterest.toFixed(2)),
            totalInterest: Number(totalInterest.toFixed(2)),
            totalPayment: Number(totalAmountPayable.toFixed(2)),
            totalAmountPayable: Number(totalAmountPayable.toFixed(2)),
            remainingBalance: principal,
            outstandingPrincipal: principal,
            schedule,
        };
    }

    // ==========================================
    // OPTION 1: EMI LOAN (Fixed duration)
    // User pays principal + interest every month.
    // Loan clears to 0 upon completion.
    // ==========================================
    if (method === "flat") {
        // Flat Interest formula:
        // Total Interest = Principal * monthlyRate * duration
        // Monthly EMI = (Principal + Total Interest) / duration
        const totalInterest = principal * monthlyRateDecimal * duration;
        const totalPayment = principal + totalInterest;
        const emi = totalPayment / duration;
        const monthlyPrincipal = principal / duration;
        const monthlyInterest = totalInterest / duration;

        let balance = principal;

        for (let month = 1; month <= duration; month++) {
            const opening = balance;
            const pPortion = month === duration ? opening : monthlyPrincipal;
            const iPortion = monthlyInterest;
            balance = Math.max(0, opening - pPortion);

            schedule.push({
                month,
                dueDate: formatDueDate(month),
                openingBalance: Number(opening.toFixed(2)),
                principal: Number(pPortion.toFixed(2)),
                interest: Number(iPortion.toFixed(2)),
                emi: Number((pPortion + iPortion).toFixed(2)),
                remainingBalance: Number(balance.toFixed(2)),
                type: "installment",
                notes: "Flat Rate EMI",
            });
        }

        return {
            principalAmount: principal,
            interestRate: rawRate,
            interestPeriod,
            repaymentType: "emi",
            calculationMethod: "flat",
            monthlyRate: Number(effectiveMonthlyPercent.toFixed(4)),
            durationMonths: duration,
            monthlyEMI: Number(emi.toFixed(2)),
            monthlyInterest: Number(monthlyInterest.toFixed(2)),
            totalInterest: Number(totalInterest.toFixed(2)),
            totalPayment: Number(totalPayment.toFixed(2)),
            totalAmountPayable: Number(totalPayment.toFixed(2)),
            remainingBalance: Number(totalPayment.toFixed(2)),
            outstandingPrincipal: principal,
            schedule,
        };
    }

    // Reducing Balance Monthly EMI (Standard Banking Formula)
    // EMI = (P * r * (1 + r)^n) / ((1 + r)^n - 1)
    const emi =
        monthlyRateDecimal === 0
            ? principal / duration
            : (principal *
                  monthlyRateDecimal *
                  Math.pow(1 + monthlyRateDecimal, duration)) /
              (Math.pow(1 + monthlyRateDecimal, duration) - 1);

    let balance = principal;

    for (let month = 1; month <= duration; month++) {
        const openingBalance = balance;
        const interest = openingBalance * monthlyRateDecimal;

        // On final month, balance out any fractional rounding
        const principalPaid = month === duration ? openingBalance : emi - interest;
        const payment = principalPaid + interest;
        balance = Math.max(0, openingBalance - principalPaid);

        schedule.push({
            month,
            dueDate: formatDueDate(month),
            openingBalance: Number(openingBalance.toFixed(2)),
            principal: Number(principalPaid.toFixed(2)),
            interest: Number(interest.toFixed(2)),
            emi: Number(payment.toFixed(2)),
            remainingBalance: Number(balance.toFixed(2)),
            type: "installment",
            notes: "Reducing Balance EMI",
        });
    }

    const totalInterest = schedule.reduce((sum, item) => sum + item.interest, 0);
    const totalPayment = schedule.reduce((sum, item) => sum + item.emi, 0);
    const firstMonthInterest =
        schedule.length > 0 ? schedule[0].interest : principal * monthlyRateDecimal;

    return {
        principalAmount: principal,
        interestRate: rawRate,
        interestPeriod,
        repaymentType: "emi",
        calculationMethod: "reducing_balance",
        monthlyRate: Number(effectiveMonthlyPercent.toFixed(4)),
        durationMonths: duration,
        monthlyEMI: Number(emi.toFixed(2)),
        monthlyInterest: Number(firstMonthInterest.toFixed(2)),
        totalInterest: Number(totalInterest.toFixed(2)),
        totalPayment: Number(totalPayment.toFixed(2)),
        totalAmountPayable: Number(totalPayment.toFixed(2)),
        remainingBalance: Number(totalPayment.toFixed(2)),
        outstandingPrincipal: principal,
        schedule,
    };
}

/**
 * Format currency in Indian numbering format (e.g. ₹10,000.00)
 */
export function formatINR(val: number | string | undefined | null): string {
    const num = Math.round(Number(val) || 0);
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0,
    }).format(num);
}
