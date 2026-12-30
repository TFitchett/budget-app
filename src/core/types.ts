export type Cents = number;      // always an integer
export type LocalDate = string;  // 'YYYY-MM-DD', local calendar date
export type YearMonth = string;  // 'YYYY-MM'

export interface Expense { id: string; amountCents: Cents; categoryId: string; date: LocalDate; note: string; createdAt: number }
export interface Sweep { id: string; amountCents: Cents; date: LocalDate; note: string; createdAt: number }
export interface Category { id: string; name: string; colorIndex: number; order: number; archived: boolean }
/** The bucket from `month` on. An amount of 0 means no bucket: the app then only tracks spending. */
export interface BucketChange { month: YearMonth; amountCents: Cents }
export interface Settings { bucketChanges: BucketChange[]; lastBackupAt: LocalDate | null; setupDone: boolean }
export interface AppData { expenses: Expense[]; sweeps: Sweep[]; categories: Category[]; settings: Settings }
export interface BackupFile extends AppData { app: 'budget-app'; schemaVersion: 1; exportedAt: string }

export const DEFAULT_SETTINGS: Settings = { bucketChanges: [], lastBackupAt: null, setupDone: false };
