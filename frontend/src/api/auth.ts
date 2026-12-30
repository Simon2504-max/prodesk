import { getPrivate, postPublic } from "./client";

export interface Me {
  user: { id: string; email: string; created_at: string };
  account: { id: string; name: string; created_at: string };
}

export interface Registration {
  accountName: string;
  email: string;
  password: string;
}

export function register({ accountName, email, password }: Registration): Promise<Me> {
  return postPublic<Me>("/auth/register", { account_name: accountName, email, password });
}

/** Returns the access token. */
export async function login(email: string, password: string): Promise<string> {
  const { access_token } = await postPublic<{ access_token: string }>("/auth/login", {
    email,
    password,
  });
  return access_token;
}

export function getMe(): Promise<Me> {
  return getPrivate<Me>("/me");
}
