export default function Login() {
  return <main><h1>Sign in</h1><form action="/session" method="post" className="grid gap-4 max-w-sm">
    <label htmlFor="password">Vault password</label>
    <input className="border rounded p-2" id="password" name="password" type="password" autoComplete="current-password" required />
    <button className="border rounded p-2" type="submit">Sign in</button>
  </form></main>;
}
