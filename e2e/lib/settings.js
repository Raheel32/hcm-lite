const address = (value, fallback) => (value || fallback).replace(/\/+$/, "");

export const BASE_URL = address(process.env.BASE_URL, "https://hcm-lite-seven-gamma.vercel.app");
export const API_URL = address(process.env.API_URL, "https://hcm-lite-api-518i.onrender.com");

// Where the web app keeps the login, in sessionStorage (frontend/src/api/client.js)
export const TOKEN_KEY = "hcm_token";

export const PHONE = { width: 375, height: 667 };
