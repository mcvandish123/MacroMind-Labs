"use client";

import { useEffect, useState } from "react";

import { api } from "@/services/api";

export default function ApiStatus() {
  const [status, setStatus] = useState("checking…");

  useEffect(() => {
    api
      .health()
      .then((res) => setStatus(`connected (${res.status})`))
      .catch((err: Error) => setStatus(`not reachable: ${err.message}`));
  }, []);

  return (
    <p className="text-lg">
      API status: <span className="font-mono">{status}</span>
    </p>
  );
}
