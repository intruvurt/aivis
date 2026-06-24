export default function AppBootLoader() {
  return (
    <div className="relative flex h-screen w-full items-center justify-center bg-slate-950 overflow-hidden">
      <style>{`
        @keyframes sweep { from { transform: translateY(-100%); } to { transform: translateY(100%); } }
        @keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.4); } }
        @keyframes fadein { from { opacity: 0; } to { opacity: 1; } }
        @keyframes blink { 0%, 100% { opacity: 0.3; } 50% { opacity: 1; } }
        .boot-sweep { animation: sweep 1.5s linear infinite; }
        .boot-pulse { animation: pulse 1.2s ease-in-out infinite; }
        .boot-fade1 { animation: fadein 0.6s ease 0.2s both; }
        .boot-fade2 { animation: fadein 0.6s ease 0.4s both; }
        .boot-fade3 { animation: fadein 0.8s ease 0.8s both; }
        .boot-dot { animation: blink 1.2s ease-in-out infinite; }
        .boot-dot:nth-child(2) { animation-delay: 0.2s; }
        .boot-dot:nth-child(3) { animation-delay: 0.4s; }
      `}</style>

      <div className="boot-sweep absolute inset-0 bg-gradient-to-b from-transparent via-cyan-500/10 to-transparent" />

      <div className="boot-pulse h-20 w-20 rounded-full bg-cyan-500/20 blur-xl" />

      <div className="relative z-10 text-center">
        <p className="boot-fade1 text-xs uppercase tracking-widest text-cyan-300">
          initializing audit engine
        </p>
        <p className="boot-fade2 mt-3 text-sm text-slate-400 font-light">
          mapping entities · loading signals · preparing scan
        </p>
        <div className="boot-fade3 mt-6 flex items-center justify-center gap-1">
          <div className="boot-dot h-1.5 w-1.5 rounded-full bg-cyan-400" />
          <div className="boot-dot h-1.5 w-1.5 rounded-full bg-cyan-400" />
          <div className="boot-dot h-1.5 w-1.5 rounded-full bg-cyan-400" />
        </div>
      </div>
    </div>
  );
}
