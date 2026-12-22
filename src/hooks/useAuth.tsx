import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider, testConnection } from '../lib/firebase';
import {
  completeOwnedShopSetup,
  discoverShopsForUser,
  verifyAndLoadShopMembership,
} from '../services/shopService';
import type { Role, Shop } from '../types/contracts';

export interface ShopMembershipEntry {
  shop: Shop;
  role: Role;
}

export interface JoinShopResult {
  ok: boolean;
  shopId?: string;
  error?: string;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isSuperAdmin: boolean;
  shops: ShopMembershipEntry[];
  incompleteShops: Shop[];
  activeShop: Shop | null;
  activeRole: Role | null;
  loadingShops: boolean;
  shopsLoaded: boolean;
  discoveryWarning: string;
  hasExplicitSelection: boolean;
  setActiveShopId: (shopId: string) => void;
  enterShop: (shopId: string) => void;
  clearActiveSelection: () => void;
  registerKnownShopId: (shopId: string) => void;
  registerCreatedShop: (shop: Shop) => void;
  joinShopById: (shopId: string) => Promise<JoinShopResult>;
  completeShopSetup: (shopId: string) => Promise<JoinShopResult>;
  refreshActiveShop: () => Promise<void>;
  refreshShops: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, displayName: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function knownShopsKey(uid: string): string {
  return `bv_known_shops_${uid}`;
}

function activeShopKey(uid: string): string {
  return `bv_active_shop_${uid}`;
}

function readKnownShopIds(uid: string): string[] {
  try {
    const raw = localStorage.getItem(knownShopsKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeKnownShopIds(uid: string, ids: string[]): void {
  try {
    localStorage.setItem(knownShopsKey(uid), JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore quota errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [shops, setShops] = useState<ShopMembershipEntry[]>([]);
  const [incompleteShops, setIncompleteShops] = useState<Shop[]>([]);
  const [activeShopIdState, setActiveShopIdState] = useState<string | null>(null);
  const [hasExplicitSelection, setHasExplicitSelection] = useState(false);
  const [loadingShops, setLoadingShops] = useState(false);
  const [shopsLoaded, setShopsLoaded] = useState(false);
  const [discoveryWarning, setDiscoveryWarning] = useState('');

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (fbUser) {
        fbUser
          .getIdTokenResult()
          .then((tokenRes) => setIsSuperAdmin(tokenRes.claims.superAdmin === true))
          .catch(() => setIsSuperAdmin(false));
      } else {
        setIsSuperAdmin(false);
        setShops([]);
        setIncompleteShops([]);
        setActiveShopIdState(null);
        setHasExplicitSelection(false);
        setShopsLoaded(false);
        setDiscoveryWarning('');
      }
    });
    return unsub;
  }, []);

  const loadShopsForUser = useCallback(async (fbUser: User) => {
    setLoadingShops(true);
    setDiscoveryWarning('');
    try {
      const cachedIds = readKnownShopIds(fbUser.uid);
      const result = await discoverShopsForUser(fbUser.uid, cachedIds);

      // Persist all discovered IDs locally for faster repeat loads
      const allIds = [
        ...result.active.map((e) => e.shop.id),
        ...result.incomplete.map((s) => s.id),
      ];
      if (allIds.length > 0) {
        writeKnownShopIds(fbUser.uid, [...cachedIds, ...allIds]);
      }

      setShops(result.active);
      setIncompleteShops(result.incomplete);
      if (result.warning) setDiscoveryWarning(result.warning);

      const storedActive = localStorage.getItem(activeShopKey(fbUser.uid));
      if (storedActive && result.active.some((e) => e.shop.id === storedActive)) {
        setActiveShopIdState(storedActive);
        setHasExplicitSelection(true);
      } else if (result.active.length === 1 && result.incomplete.length === 0) {
        // Confirmed UX rule: auto-enter directly when exactly one active boutique exists
        setActiveShopIdState(result.active[0].shop.id);
        setHasExplicitSelection(true);
      } else {
        setActiveShopIdState(result.active.length > 0 ? result.active[0].shop.id : null);
        setHasExplicitSelection(false);
      }
      setShopsLoaded(true);
    } finally {
      setLoadingShops(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void loadShopsForUser(user);
    }
  }, [authReady, user, loadShopsForUser]);

  const setActiveShopId = useCallback(
    (shopId: string) => {
      setActiveShopIdState(shopId);
      setHasExplicitSelection(true);
      if (user) {
        try {
          localStorage.setItem(activeShopKey(user.uid), shopId);
        } catch {
          // ignore
        }
      }
    },
    [user]
  );

  const enterShop = useCallback(
    (shopId: string) => {
      setActiveShopId(shopId);
    },
    [setActiveShopId]
  );

  const clearActiveSelection = useCallback(() => {
    setHasExplicitSelection(false);
  }, []);

  const registerKnownShopId = useCallback(
    (shopId: string) => {
      if (!user) return;
      const next = Array.from(new Set([...readKnownShopIds(user.uid), shopId]));
      writeKnownShopIds(user.uid, next);
    },
    [user]
  );

  const registerCreatedShop = useCallback(
    (shop: Shop) => {
      if (!user) return;
      const nextIds = Array.from(new Set([...readKnownShopIds(user.uid), shop.id]));
      writeKnownShopIds(user.uid, nextIds);
      setShops((prev) => {
        if (prev.some((e) => e.shop.id === shop.id)) return prev;
        return [...prev, { shop, role: 'owner' as const }].sort((a, b) => a.shop.name.localeCompare(b.shop.name));
      });
      setIncompleteShops((prev) => prev.filter((s) => s.id !== shop.id));
      setActiveShopIdState(shop.id);
      setHasExplicitSelection(true);
      setShopsLoaded(true);
      try {
        localStorage.setItem(activeShopKey(user.uid), shop.id);
      } catch {
        // ignore
      }
    },
    [user]
  );

  const joinShopById = useCallback(
    async (shopId: string): Promise<JoinShopResult> => {
      if (!user) return { ok: false, error: 'Sign in first before joining a boutique.' };
      const res = await verifyAndLoadShopMembership(shopId, user.uid);
      if (!res.ok) return { ok: false, error: res.error };

      const verifiedShop = res.entry.shop;
      writeKnownShopIds(user.uid, [...readKnownShopIds(user.uid), verifiedShop.id]);
      setShops((prev) => {
        const filtered = prev.filter((e) => e.shop.id !== verifiedShop.id);
        return [...filtered, res.entry].sort((a, b) => a.shop.name.localeCompare(b.shop.name));
      });
      setIncompleteShops((prev) => prev.filter((s) => s.id !== verifiedShop.id));
      setActiveShopIdState(verifiedShop.id);
      setHasExplicitSelection(true);
      try {
        localStorage.setItem(activeShopKey(user.uid), verifiedShop.id);
      } catch {
        // ignore
      }
      return { ok: true, shopId: verifiedShop.id };
    },
    [user]
  );

  const completeShopSetup = useCallback(
    async (shopId: string): Promise<JoinShopResult> => {
      if (!user) return { ok: false, error: 'Sign in first to finish setup.' };
      const target = incompleteShops.find((s) => s.id === shopId);
      if (!target) {
        return { ok: false, error: 'Could not find that incomplete boutique in your account.' };
      }
      try {
        const entry = await completeOwnedShopSetup({
          shop: target,
          ownerUid: user.uid,
          ownerEmail: user.email || '',
          ownerName: user.displayName || user.email || 'Owner',
        });
        writeKnownShopIds(user.uid, [...readKnownShopIds(user.uid), target.id]);
        setIncompleteShops((prev) => prev.filter((s) => s.id !== target.id));
        setShops((prev) => {
          const filtered = prev.filter((e) => e.shop.id !== target.id);
          return [...filtered, entry].sort((a, b) => a.shop.name.localeCompare(b.shop.name));
        });
        setActiveShopIdState(target.id);
        setHasExplicitSelection(true);
        try {
          localStorage.setItem(activeShopKey(user.uid), target.id);
        } catch {
          // ignore
        }
        return { ok: true, shopId: target.id };
      } catch (err: unknown) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to complete boutique setup.',
        };
      }
    },
    [user, incompleteShops]
  );

  const refreshShops = useCallback(async () => {
    if (!user) return;
    await loadShopsForUser(user);
  }, [user, loadShopsForUser]);

  const refreshActiveShop = useCallback(async () => {
    if (!user || !activeShopIdState) return;
    try {
      const shopSnap = await getDoc(doc(db, 'shops', activeShopIdState));
      if (!shopSnap.exists()) return;
      const shopData = { id: shopSnap.id, ...(shopSnap.data() as Omit<Shop, 'id'>) };
      setShops((prev) =>
        prev.map((entry) => (entry.shop.id === activeShopIdState ? { ...entry, shop: shopData } : entry))
      );
    } catch {
      // ignore transient error
    }
  }, [user, activeShopIdState]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string, displayName: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
  }, []);

  const signOut = useCallback(async () => {
    await fbSignOut(auth);
  }, []);

  const activeEntry = shops.find((s) => s.shop.id === activeShopIdState) ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isSuperAdmin,
        shops,
        incompleteShops,
        activeShop: activeEntry?.shop ?? null,
        activeRole: activeEntry?.role ?? null,
        loadingShops,
        shopsLoaded,
        discoveryWarning,
        hasExplicitSelection,
        setActiveShopId,
        enterShop,
        clearActiveSelection,
        registerKnownShopId,
        registerCreatedShop,
        joinShopById,
        completeShopSetup,
        refreshActiveShop,
        refreshShops,
        signInWithGoogle,
        signInEmail,
        signUpEmail,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
