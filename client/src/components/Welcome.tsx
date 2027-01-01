import { lazy, useState } from "react";
import { ArrowLeft } from "lucide-react";
import Landing from "../landing/Landing";
import Brand from "./Brand";

const Login = lazy(() => import("./Login"));
const Signup = lazy(() => import("./Signup"));

export default function Welcome({ onDestination }: { onDestination: (view: string) => void }) {
  const [screen, setScreen] = useState("home");
  function navigate(next: string, view = "") {
    onDestination(view);
    setScreen(next);
    if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    window.scrollTo(0, 0);
  }
  if (screen === "home") return <Landing signIn={view => navigate("login", view)} register={() => navigate("signup")} />;
  return (
    <main className="auth-layout">
      <div className="auth-bar">
        <Brand />
        <button onClick={() => navigate("home")}><ArrowLeft size={17} /> Back to home</button>
      </div>
      <div className="auth-body">
        <aside>
          <span className="eyeline">AgroNex / Farm workspace</span>
          <h2>Smarter farming.<br /><span>Healthier crops.</span></h2>
          <img src="/farm.webp" width="720" height="540" alt="" />
        </aside>
        <div className="auth-form">
          {screen === "login"
            ? <Login onSwitch={() => setScreen("signup")} />
            : <Signup onSwitch={() => setScreen("login")} />}
        </div>
      </div>
    </main>
  );
}
