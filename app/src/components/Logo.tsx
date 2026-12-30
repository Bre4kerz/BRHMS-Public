import logoDark from "../assets/logo.png";
import logoLight from "../assets/logo-light.png";

// El PNG original es casi blanco -- invisible en modo claro. El cambio
// de imagen es puro CSS (ver .logo-dark/.logo-light en index.css) para
// que funcione también en Login, que no lee el estado de tema en JS.
export function Logo({ className = "" }: { className?: string }) {
  return (
    <>
      <img src={logoDark} alt="BRHMS" className={`logo-dark ${className}`} />
      <img src={logoLight} alt="BRHMS" className={`logo-light ${className}`} />
    </>
  );
}
