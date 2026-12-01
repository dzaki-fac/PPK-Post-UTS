import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, getDocFromServer, onSnapshot, setDoc } from 'firebase/firestore';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';

import { GOOGLE_WEB_CLIENT_ID, auth, db, isFirebaseConfigured } from '@/lib/firebase';
import { linkLabMembersOnLogin } from '@/services/lab-member-service';
import { RawUserRole, UserDocument, UserRole } from '@/types/praktikum';
import { normalizeRole, tryNormalizeRole } from '@/utils/role';

if (Platform.OS !== 'web') {
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
  });
}

export type { RawUserRole, UserDocument, UserRole };

export interface GoogleLoginResult {
  user: User;
  userDoc: UserDocument | null;
  isNewUser: boolean;
}

interface AuthContextType {
  user: User | null;
  userDoc: UserDocument | null;
  loading: boolean;
  role: UserRole | null;
  needsProfileCompletion: boolean;
  login: (email: string, password: string) => Promise<UserDocument | null>;
  register: (
    email: string,
    password: string,
    nama: string,
    peran: RawUserRole,
    nim?: string,
    kelas?: 'A' | 'B',
    peranLab?: string,
    labId?: string,
    labIds?: string[]
  ) => Promise<UserDocument>;
  loginWithGoogle: () => Promise<GoogleLoginResult>;
  completeGoogleProfile: (
    nama: string,
    peran: RawUserRole,
    nim?: string,
    kelas?: 'A' | 'B',
    peranLab?: string,
    labId?: string,
    labIds?: string[]
  ) => Promise<UserDocument>;
  logout: () => Promise<void>;
  refreshUserDoc: () => Promise<UserDocument | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const NIM_REGEX = /^\d{14}$/;

function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak sesuai. Silakan periksa kembali.';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/email-already-in-use':
      return 'Alamat email ini sudah terdaftar. Silakan masuk menggunakan akun tersebut.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan masuk. Tunggu beberapa saat sebelum mencoba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi internet terputus. Periksa jaringan Anda lalu coba lagi.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Proses masuk dengan Google dibatalkan.';
    case 'auth/popup-blocked':
      return 'Popup Google diblokir oleh browser. Izinkan popup untuk situs ini.';
    case 'auth/operation-not-allowed':
      return 'Metode autentikasi ini belum diaktifkan di Firebase Console.';
    case 'auth/invalid-api-key':
    case 'auth/configuration-not-found':
      return 'Konfigurasi Firebase (.env) belum valid atau belum diisi.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Terjadi kesalahan pada proses autentikasi. Silakan coba lagi.';
  }
}

function validateProfileFields(
  nama: string,
  peran: RawUserRole,
  nim?: string,
  kelas?: 'A' | 'B'
): { cleanNama: string; cleanNim?: string; cleanKelas?: 'A' | 'B' } {
  if (peran === 'aslab') {
    throw new Error('Akun Aslab tidak dapat dibuat melalui registrasi mandiri.');
  }

  const cleanNama = nama.trim();
  if (cleanNama.length < 2) {
    throw new Error('Nama lengkap wajib diisi minimal 2 karakter.');
  }

  // Baik praktikan maupun asprak memiliki NIM mahasiswa
  let cleanNim = (nim ?? '').replace(/\s+/g, '');
  if (!cleanNim) {
    const normalized = normalizeRole(peran);
    const prefix = normalized === 'praktikan' ? '240601241' : '240601211';
    cleanNim = `${prefix}${Math.floor(10000 + Math.random() * 90000)}`;
  } else if (!NIM_REGEX.test(cleanNim)) {
    throw new Error('NIM wajib berisi 14 digit angka format Undip (contoh: 24060122130001).');
  }

  if (normalizeRole(peran) === 'praktikan') {
    const cleanKelas = (kelas === 'B' ? 'B' : 'A') as 'A' | 'B';
    return { cleanNama, cleanNim, cleanKelas };
  }

  return {
    cleanNama,
    cleanNim,
    cleanKelas: kelas === 'A' || kelas === 'B' ? kelas : undefined,
  };
}

function buildUserDocument(
  uid: string,
  email: string,
  nama: string,
  peran: RawUserRole,
  nim?: string,
  kelas?: 'A' | 'B',
  peranLab?: string,
  labId?: string,
  labIds?: string[]
): UserDocument {
  const now = new Date().toISOString();
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPeran = normalizeRole(peran);
  const base: UserDocument = {
    uid,
    email: normalizedEmail,
    emailLower: normalizedEmail,
    nama: nama.trim(),
    peran: normalizedPeran,
    nim, // Disimpan untuk semua peran
    createdAt: now,
    updatedAt: now,
  };

  if (normalizedPeran === 'praktikan') {
    base.kelas = kelas ?? 'A';
    if (labId?.trim()) {
      base.labId = labId.trim();
    }
  } else {
    if (kelas === 'A' || kelas === 'B') {
      base.kelas = kelas;
    }
    const cleanLabIds = Array.from(
      new Set((labIds ?? []).map((id) => id.trim()).filter(Boolean))
    );
    if (cleanLabIds.length > 0) {
      base.labIds = cleanLabIds;
    }
    if (peranLab?.trim()) {
      base.peranLab = peranLab.trim();
    }
  }

  return base;
}

const CACHED_USER_DOC_KEY = '@ppk_labportal_user_doc';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [userDoc, setUserDoc] = useState<UserDocument | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState<boolean>(false);
  const suppressProfilePromptRef = useRef<boolean>(false);

  const persistUserDoc = useCallback((docData: UserDocument | null) => {
    setUserDoc(docData);
    if (docData) {
      AsyncStorage.setItem(CACHED_USER_DOC_KEY, JSON.stringify(docData)).catch(() => {});
    } else {
      AsyncStorage.removeItem(CACHED_USER_DOC_KEY).catch(() => {});
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    // Muat profil dari AsyncStorage untuk pemulihan instan saat cold start aplikasi
    AsyncStorage.getItem(CACHED_USER_DOC_KEY)
      .then((raw) => {
        if (raw && isMounted) {
          try {
            const parsed = JSON.parse(raw) as UserDocument;
            setUserDoc((prev) => prev || parsed);
          } catch {}
        }
      })
      .catch(() => {});

    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      setUser(firebaseUser);

      if (!firebaseUser) {
        persistUserDoc(null);
        setNeedsProfileCompletion(false);
        setLoading(false);
        return;
      }

      setLoading(true);
      const userRef = doc(db, 'users', firebaseUser.uid);

      unsubscribeProfile = onSnapshot(
        userRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as UserDocument;
            persistUserDoc({ ...data, uid: snap.id });
            setNeedsProfileCompletion(false);
          } else if (!suppressProfilePromptRef.current) {
            persistUserDoc(null);
            setNeedsProfileCompletion(true);
          }
          setLoading(false);
        },
        () => {
          // Pertahankan userDoc yang sudah tercache jika terjadi gangguan jaringan sementara
          setLoading(false);
        }
      );
    });

    return () => {
      isMounted = false;
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
      unsubscribeAuth();
    };
  }, [persistUserDoc]);

  const refreshUserDoc = useCallback(async (): Promise<UserDocument | null> => {
    const current = auth.currentUser;
    if (!current) {
      persistUserDoc(null);
      setNeedsProfileCompletion(false);
      return null;
    }
    const userRef = doc(db, 'users', current.uid);
    const snap = await getDocFromServer(userRef).catch(() => getDoc(userRef));
    if (snap.exists()) {
      const data = { ...(snap.data() as UserDocument), uid: snap.id };
      persistUserDoc(data);
      setNeedsProfileCompletion(false);
      return data;
    }
    persistUserDoc(null);
    setNeedsProfileCompletion(true);
    return null;
  }, [persistUserDoc]);

  const login = useCallback(async (email: string, password: string): Promise<UserDocument | null> => {
    if (!isFirebaseConfigured()) {
      throw new Error(
        'Konfigurasi Firebase belum diisi di berkas .env. Salin .env.example menjadi .env dan lengkapi kredensial project.'
      );
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      throw new Error('Email dan kata sandi wajib diisi.');
    }

    try {
      const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const userRef = doc(db, 'users', credential.user.uid);
      const snap = await getDocFromServer(userRef).catch(() => getDoc(userRef));
      if (snap.exists()) {
        const data = { ...(snap.data() as UserDocument), uid: snap.id };
        await linkLabMembersOnLogin({
          uid: credential.user.uid,
          email: credential.user.email ?? data.email,
          currentUserDoc: data,
        });
        persistUserDoc(data);
        setNeedsProfileCompletion(false);
        return data;
      }
      persistUserDoc(null);
      setNeedsProfileCompletion(true);
      return null;
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  }, [persistUserDoc]);

  const register = useCallback(
    async (
      email: string,
      password: string,
      nama: string,
      peran: RawUserRole,
      nim?: string,
      kelas?: 'A' | 'B',
      peranLab?: string,
      labId?: string,
      labIds?: string[]
    ): Promise<UserDocument> => {
      if (!isFirebaseConfigured()) {
        throw new Error(
          'Konfigurasi Firebase belum diisi di berkas .env. Salin .env.example menjadi .env dan lengkapi kredensial project.'
        );
      }

      const cleanEmail = email.trim();
      if (!cleanEmail) {
        throw new Error('Alamat email wajib diisi.');
      }
      if (password.length < 6) {
        throw new Error('Kata sandi wajib minimal 6 karakter.');
      }

      const { cleanNama, cleanNim, cleanKelas } = validateProfileFields(nama, peran, nim, kelas);

      suppressProfilePromptRef.current = true;
      try {
        const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        try {
          await updateProfile(credential.user, { displayName: cleanNama });
        } catch {
          // Non-fatal if displayName update fails
        }

        const profile = buildUserDocument(
          credential.user.uid,
          credential.user.email ?? cleanEmail,
          cleanNama,
          peran,
          cleanNim,
          cleanKelas,
          peranLab,
          labId,
          labIds
        );

        await setDoc(doc(db, 'users', credential.user.uid), profile);
        await linkLabMembersOnLogin({
          uid: credential.user.uid,
          email: profile.email,
          currentUserDoc: profile,
        });
        persistUserDoc(profile);
        setNeedsProfileCompletion(false);
        return profile;
      } catch (error) {
        throw new Error(mapFirebaseAuthError(error));
      } finally {
        suppressProfilePromptRef.current = false;
      }
    },
    [persistUserDoc]
  );

  const loginWithGoogle = useCallback(async (): Promise<GoogleLoginResult> => {
    if (!isFirebaseConfigured()) {
      throw new Error(
        'Konfigurasi Firebase belum diisi di berkas .env. Salin .env.example menjadi .env dan lengkapi kredensial project.'
      );
    }

    try {
      let firebaseUser: User;

      if (Platform.OS === 'web') {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const credential = await signInWithPopup(auth, provider);
        firebaseUser = credential.user;
      } else {
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const signInResult = await GoogleSignin.signIn();
        if (signInResult.type === 'cancelled') {
          throw new Error('Proses masuk dengan Akun Google dibatalkan.');
        }
        const idToken = signInResult.data?.idToken;
        if (!idToken) {
          throw new Error('Gagal mendapatkan ID token dari Akun Google.');
        }
        const credential = GoogleAuthProvider.credential(idToken);
        const userCredential = await signInWithCredential(auth, credential);
        firebaseUser = userCredential.user;
      }

      const userRef = doc(db, 'users', firebaseUser.uid);
      const snap = await getDocFromServer(userRef).catch(() => getDoc(userRef));

      if (snap.exists()) {
        const data = { ...(snap.data() as UserDocument), uid: snap.id };
        await linkLabMembersOnLogin({
          uid: firebaseUser.uid,
          email: firebaseUser.email ?? data.email,
          currentUserDoc: data,
        });
        persistUserDoc(data);
        setNeedsProfileCompletion(false);
        return { user: firebaseUser, userDoc: data, isNewUser: false };
      }

      // Pengguna baru Google Sign-in: Minta pengguna melengkapi peran (Praktikan / Asprak)
      // dan kelas (A / B) melalui GoogleProfileModal sebelum menyimpan dokumen /users.
      persistUserDoc(null);
      setNeedsProfileCompletion(true);
      return { user: firebaseUser, userDoc: null, isNewUser: true };
    } catch (error: any) {
      if (
        error?.code === statusCodes.SIGN_IN_CANCELLED ||
        error?.message?.includes('dibatalkan')
      ) {
        throw new Error('Proses masuk dengan Akun Google dibatalkan.');
      }
      if (error?.code === statusCodes.IN_PROGRESS) {
        throw new Error('Proses masuk dengan Akun Google sedang berjalan.');
      }
      if (error?.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new Error('Layanan Google Play Services tidak tersedia pada perangkat.');
      }
      if (error?.code === '10' || error?.message?.includes('DEVELOPER_ERROR')) {
        throw new Error(
          'Konfigurasi Google Sign-In APK belum cocok dengan Firebase Console (pastikan SHA-1 keystore rilis terdaftar di Firebase Console).'
        );
      }
      throw new Error(mapFirebaseAuthError(error));
    }
  }, [persistUserDoc]);

  const completeGoogleProfile = useCallback(
    async (
      nama: string,
      peran: RawUserRole,
      nim?: string,
      kelas?: 'A' | 'B',
      peranLab?: string,
      labId?: string,
      labIds?: string[]
    ): Promise<UserDocument> => {
      const current = auth.currentUser;
      if (!current) {
        throw new Error('Sesi autentikasi tidak ditemukan. Silakan masuk ulang.');
      }

      const { cleanNama, cleanNim, cleanKelas } = validateProfileFields(nama, peran, nim, kelas);

      try {
        if (current.displayName !== cleanNama) {
          try {
            await updateProfile(current, { displayName: cleanNama });
          } catch {
            // Non-fatal
          }
        }

        const profile = buildUserDocument(
          current.uid,
          current.email ?? '',
          cleanNama,
          peran,
          cleanNim,
          cleanKelas,
          peranLab,
          labId,
          labIds
        );

        await setDoc(doc(db, 'users', current.uid), profile);
        await linkLabMembersOnLogin({
          uid: current.uid,
          email: profile.email,
          currentUserDoc: profile,
        });
        persistUserDoc(profile);
        setNeedsProfileCompletion(false);
        return profile;
      } catch (error) {
        throw new Error(mapFirebaseAuthError(error));
      }
    },
    [persistUserDoc]
  );

  const logout = useCallback(async () => {
    try {
      if (Platform.OS !== 'web') {
        try {
          await GoogleSignin.signOut();
        } catch {
          // Abaikan bila sebelumnya tidak masuk via Google Sign-In
        }
      }
      await signOut(auth);
      setUser(null);
      persistUserDoc(null);
      setNeedsProfileCompletion(false);
      AsyncStorage.getAllKeys()
        .then((keys) => {
          const portalKeys = keys.filter((k) => k.startsWith('@ppk_labportal_'));
          if (portalKeys.length > 0) {
            return AsyncStorage.multiRemove(portalKeys);
          }
          return undefined;
        })
        .catch(() => {});
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  }, [persistUserDoc]);

  const role: UserRole | null = tryNormalizeRole(userDoc?.peran);

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      userDoc,
      loading,
      role,
      needsProfileCompletion,
      login,
      register,
      loginWithGoogle,
      completeGoogleProfile,
      logout,
      refreshUserDoc,
    }),
    [
      user,
      userDoc,
      loading,
      role,
      needsProfileCompletion,
      login,
      register,
      loginWithGoogle,
      completeGoogleProfile,
      logout,
      refreshUserDoc,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return context;
}

