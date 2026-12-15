// In-memory runtime cache for blazing-fast navigation across pages
// Implements Stale-While-Revalidate pattern so pages render in 0ms

export interface CachedClient {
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
    calculationMethod?: string;
    loanDuration: number;
    startDate: string;
    monthlyEMI: number;
    monthlyInterest: number;
    totalInterest: number;
    totalAmountPayable: number;
    remainingBalance: number;
    repaymentType?: "emi" | "monthly_interest";
    interestPeriod?: "monthly" | "yearly";
    outstandingPrincipal?: number;
    principalPaid?: number;
    interestPaid?: number;
    paymentDueDate?: string;
    notes?: string;
    status: string;
    createdAt?: unknown;
    createdBy?: string;
}

export interface CachedTeamMember {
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
    createdAt?: string;
    createdBy?: string;
    uid?: string;
    [key: string]: unknown;
}

// Global in-memory storage (persists during client-side session)
let cachedClients: CachedClient[] | null = null;
const clientByIdCache = new Map<string, CachedClient>();

let cachedTeamMembers: CachedTeamMember[] | null = null;
const memberByIdCache = new Map<string, CachedTeamMember>();

// Client Cache Helpers
export function setCachedClients(clients: CachedClient[]) {
    cachedClients = clients;
    for (const c of clients) {
        if (c.id) clientByIdCache.set(c.id, c);
        if (c.clientId) clientByIdCache.set(c.clientId, c);
    }
}

export function getCachedClients(): CachedClient[] | null {
    return cachedClients;
}

export function getCachedClientById(id: string): CachedClient | null {
    if (!id) return null;
    return clientByIdCache.get(id) || null;
}

export function updateCachedClient(client: CachedClient) {
    if (client.id) clientByIdCache.set(client.id, client);
    if (client.clientId) clientByIdCache.set(client.clientId, client);
    if (cachedClients) {
        const index = cachedClients.findIndex(
            (c) => c.id === client.id || c.clientId === client.clientId
        );
        if (index >= 0) {
            cachedClients[index] = client;
        } else {
            cachedClients.unshift(client);
        }
    }
}

export function removeCachedClient(id: string) {
    clientByIdCache.delete(id);
    if (cachedClients) {
        cachedClients = cachedClients.filter((c) => c.id !== id && c.clientId !== id);
    }
}

// Team Member Cache Helpers
export function setCachedTeamMembers(members: CachedTeamMember[]) {
    cachedTeamMembers = members;
    for (const m of members) {
        if (m.id) memberByIdCache.set(m.id, m);
        if (m.teamMemberId) memberByIdCache.set(m.teamMemberId, m);
        if (m.email) memberByIdCache.set(m.email.toLowerCase(), m);
    }
}

export function getCachedTeamMembers(): CachedTeamMember[] | null {
    return cachedTeamMembers;
}

export function getCachedTeamMemberById(id: string): CachedTeamMember | null {
    if (!id) return null;
    const cleanId = decodeURIComponent(id);
    return (
        memberByIdCache.get(cleanId) ||
        memberByIdCache.get(cleanId.toLowerCase()) ||
        null
    );
}

export function updateCachedTeamMember(member: CachedTeamMember) {
    if (member.id) memberByIdCache.set(member.id, member);
    if (member.teamMemberId) memberByIdCache.set(member.teamMemberId, member);
    if (member.email) memberByIdCache.set(member.email.toLowerCase(), member);
    if (cachedTeamMembers) {
        const index = cachedTeamMembers.findIndex(
            (m) => m.id === member.id || m.teamMemberId === member.teamMemberId
        );
        if (index >= 0) {
            cachedTeamMembers[index] = member;
        } else {
            cachedTeamMembers.unshift(member);
        }
    }
}

export function removeCachedTeamMember(id: string) {
    memberByIdCache.delete(id);
    if (cachedTeamMembers) {
        cachedTeamMembers = cachedTeamMembers.filter(
            (m) => m.id !== id && m.teamMemberId !== id && m.email !== id
        );
    }
}
