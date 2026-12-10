import { adminAuth } from "@/lib/firebase/admin";
import { handle, parseBody, ApiError } from "@/lib/auth/guard";
import { establishSession } from "@/lib/auth/login";
import { loginSessionSchema } from "@/lib/validators";

/** Exchange an already-verified Firebase ID token for a server-side session (used by tests and API clients). */
export const POST = handle(async (req: Request) => {
  const { idToken } = await parseBody(req, loginSessionSchema);
  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(idToken, true);
  } catch {
    throw new ApiError(401, "Invalid credentials");
  }
  if (Date.now() / 1000 - decoded.auth_time > 5 * 60) throw new ApiError(401, "Recent sign-in required");
  return establishSession(decoded.uid, req);
});
