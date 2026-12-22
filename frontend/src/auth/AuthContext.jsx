import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getToken, setToken, setUnauthorizedHandler } from "../api/client.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);       // {id, email, role, must_change_password, mfa_setup_required}
  const [loading, setLoading] = useState(true); // true while we check a saved token

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const loadMe = useCallback(async () => {
    const me = await api("/auth/me");
    setUser(me);
    return me;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!getToken()) { setLoading(false); return; }
    loadMe().catch(logout).finally(() => setLoading(false));
  }, [loadMe, logout]);

  // Returns { mfaToken } when a code is still needed: pass it to finishLogin
  const login = async (email, password) => {
    const res = await api("/auth/login", { method: "POST", body: { email, password } });
    if (res.mfa_required) return { mfaToken: res.mfa_token };
    setToken(res.access_token);
    return { me: await loadMe() };
  };

  const finishLogin = async (mfa_token, code) => {
    const res = await api("/auth/mfa/login", { method: "POST", body: { mfa_token, code } });
    setToken(res.access_token);
    return loadMe();
  };

  const changePassword = async (current_password, new_password) => {
    const res = await api("/auth/change-password", {
      method: "POST",
      body: { current_password, new_password },
    });
    setToken(res.access_token); // the old token was ended by the change
    return loadMe();
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, finishLogin, logout, changePassword, refresh: loadMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
