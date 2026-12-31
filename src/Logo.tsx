/** The project logo. One fixed file, so no theme or custom CSS recolours it. */
export default function Logo({ className = "" }: { className?: string }) {
  return (
    <img
      className={`logo-mark ${className}`}
      src={import.meta.env.BASE_URL + "icon.svg"}
      alt=""
    />
  );
}
