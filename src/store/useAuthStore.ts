import { create } from 'zustand';
import type { PublicUser } from '@/types/models';
import { loginUser, logoutUser } from '@/services/authService';
import { repositories } from '@/data/repositories';
import { usePosStore } from '@/store/usePosStore';

const AUTH_SESSION_KEY = 'minimart_pos_auth_session_v3';

interface AuthState {
  user: PublicUser | null;
  isLoading: boolean;
  sessionReady: boolean;
  hydrateSession: () => Promise<void>;
  login: (usernameOrEmail: string, password: string) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refreshUser: (updated: PublicUser) => void;
}

function loadSavedUser(): PublicUser | null {
  if (typeof window !== 'undefined' && window.posApi) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PublicUser;
  } catch {
    return null;
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: loadSavedUser(),
  isLoading: false,
  sessionReady: false,

  async hydrateSession() {
    if (typeof window !== 'undefined' && window.posApi?.users.getCurrentSession) {
      try {
        const verified = await window.posApi.users.getCurrentSession();
        set({ user: verified, sessionReady: true });
      } catch {
        set({ user: null, sessionReady: true });
      }
      return;
    }

    const saved = get().user;
    if (saved) {
      try {
        const verified = await repositories.users.getById(saved.id);
        if (!verified || !verified.isActive) {
          window.sessionStorage.removeItem(AUTH_SESSION_KEY);
          set({ user: null, sessionReady: true });
        } else {
          window.sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(verified));
          set({ user: verified, sessionReady: true });
        }
      } catch {
        window.sessionStorage.removeItem(AUTH_SESSION_KEY);
        set({ user: null, sessionReady: true });
      }
      return;
    }
    set({ sessionReady: true });
  },

  async login(usernameOrEmail, password) {
    set({ isLoading: true });
    try {
      const user = await loginUser(usernameOrEmail, password);
      if (!window.posApi) {
        window.sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(user));
      }
      set({ user, isLoading: false, sessionReady: true });
      return user;
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  async logout() {
    const current = get().user;
    if (current) {
      try {
        if (window.posApi?.users.logoutSession) {
          await repositories.users.logoutSession?.();
        } else {
          await logoutUser(current);
        }
      } catch {
        // Proceed with clearing session even if log append fails.
      }
    }
    window.sessionStorage.removeItem(AUTH_SESSION_KEY);
    usePosStore.getState().clearCart();
    set({ user: null });
  },

  refreshUser(updated) {
    if (!window.posApi) {
      window.sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(updated));
    }
    set({ user: updated });
  },
}));
