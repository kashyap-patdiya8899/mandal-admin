/** Call the panel's API. Goes to the login page when the session has ended. */
export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('No connection. Please try again.')
  }
  const out = await res.json().catch(() => ({ error: 'The server did not answer properly. Please try again.' }))
  if (res.status === 401 && path !== 'login') window.location.assign('/login')
  if (!res.ok || out.error) throw new Error(out.error ?? 'Something went wrong')
  return out as T
}
