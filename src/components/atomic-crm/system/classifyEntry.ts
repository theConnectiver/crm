const IPV4 = /^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/;
const IPV6 = /^[0-9a-f]*:[0-9a-f:.]*(\/\d{1,3})?$/i;

/** An IP address or network, a sender address, or a bare domain (kept as @domain). */
export const classifyEntry = (
  raw: string,
): { kind: "ip" | "sender"; address: string } => {
  const value = raw.trim().toLowerCase();
  if (IPV4.test(value) || IPV6.test(value))
    return { kind: "ip", address: value };
  return { kind: "sender", address: value.includes("@") ? value : `@${value}` };
};
