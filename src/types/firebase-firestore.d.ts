// Type shim for @firebase/firestore@4.21.0 (bundled with firebase@13.5.1), which omitted .d.ts files in its npm tarball.
// Remove once upstream @firebase/firestore restores published declarations.
declare module 'firebase/firestore' {
  export type Unsubscribe = () => void;

  export interface Firestore {
    readonly type: 'firestore';
    readonly app: unknown;
  }

  export interface DocumentReference<T = Record<string, any>> {
    readonly id: string;
    readonly path: string;
    readonly type: 'document';
    _data?: T;
  }

  export interface CollectionReference<T = Record<string, any>> {
    readonly id: string;
    readonly path: string;
    readonly type: 'collection';
    _data?: T;
  }

  export interface Query<T = Record<string, any>> {
    readonly type: 'query' | 'collection';
    _data?: T;
  }

  export interface QueryConstraint {
    readonly type: string;
  }

  export interface DocumentSnapshot<T = Record<string, any>> {
    readonly id: string;
    readonly ref: DocumentReference<T>;
    exists(): boolean;
    data(): T;
  }

  export interface QueryDocumentSnapshot<T = Record<string, any>> extends DocumentSnapshot<T> {
    data(): T;
  }

  export interface QuerySnapshot<T = Record<string, any>> {
    readonly docs: QueryDocumentSnapshot<T>[];
    readonly empty: boolean;
    readonly size: number;
    forEach(callback: (result: QueryDocumentSnapshot<T>) => void): void;
  }

  export interface FirestoreError extends Error {
    code: string;
    message: string;
    name: string;
  }

  export interface FieldValue {
    readonly _methodName: string;
  }

  export interface Transaction {
    get<T = Record<string, any>>(documentRef: DocumentReference<T>): Promise<DocumentSnapshot<T>>;
    set<T = Record<string, any>>(documentRef: DocumentReference<T>, data: T, options?: { merge?: boolean }): Transaction;
    update(documentRef: DocumentReference<any>, data: Record<string, any>): Transaction;
    delete(documentRef: DocumentReference<any>): Transaction;
  }

  export interface WriteBatch {
    set<T = Record<string, any>>(documentRef: DocumentReference<T>, data: T, options?: { merge?: boolean }): WriteBatch;
    update(documentRef: DocumentReference<any>, data: Record<string, any>): WriteBatch;
    delete(documentRef: DocumentReference<any>): WriteBatch;
    commit(): Promise<void>;
  }

  export function getFirestore(app?: unknown, databaseId?: string): Firestore;
  export function doc(firestore: Firestore | CollectionReference<any> | DocumentReference<any>, path: string, ...pathSegments: string[]): DocumentReference<any>;
  export function collection(firestore: Firestore | DocumentReference<any> | CollectionReference<any>, path: string, ...pathSegments: string[]): CollectionReference<any>;
  export function query<T = Record<string, any>>(query: Query<T>, ...queryConstraints: QueryConstraint[]): Query<T>;
  export function where(fieldPath: string, opStr: string, value: unknown): QueryConstraint;
  export function limit(limitCount: number): QueryConstraint;
  export function getDocFromServer<T = Record<string, any>>(reference: DocumentReference<T>): Promise<DocumentSnapshot<T>>;
  export function getDocs<T = Record<string, any>>(query: Query<T>): Promise<QuerySnapshot<T>>;
  export function setDoc<T = Record<string, any>>(reference: DocumentReference<T>, data: T, options?: { merge?: boolean }): Promise<void>;
  export function updateDoc(reference: DocumentReference<any>, data: Record<string, any>): Promise<void>;
  export function deleteDoc(reference: DocumentReference<any>): Promise<void>;
  export function serverTimestamp(): FieldValue;
  export function runTransaction<T>(firestore: Firestore, updateFunction: (transaction: Transaction) => Promise<T>): Promise<T>;
  export function writeBatch(firestore: Firestore): WriteBatch;
  export function onSnapshot<T = Record<string, any>>(
    reference: DocumentReference<T>,
    onNext: (snapshot: DocumentSnapshot<T>) => void,
    onError?: (error: FirestoreError) => void
  ): Unsubscribe;
  export function onSnapshot<T = Record<string, any>>(
    query: Query<T>,
    onNext: (snapshot: QuerySnapshot<T>) => void,
    onError?: (error: FirestoreError) => void
  ): Unsubscribe;
}
