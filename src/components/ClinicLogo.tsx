export function ClinicLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="40" height="40" rx="10" fill="#0F172A" />
      <path
        d="M12.5 11.5C16.5 9.5 23.5 9.5 27.5 11.5C29.8 12.6 30.5 15.6 29.6 18.7C28.8 21.4 27.2 24.4 26.2 27.8C25.7 29.4 24.3 30.2 23.2 29.6C22 29 21.6 26.8 20 26.8C18.4 26.8 18 29 16.8 29.6C15.7 30.2 14.3 29.4 13.8 27.8C12.8 24.4 11.2 21.4 10.4 18.7C9.5 15.6 10.2 12.6 12.5 11.5Z"
        stroke="#2DD4BF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M20 14.5V21.5M16.5 18H23.5"
        stroke="#F8FAFC"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
