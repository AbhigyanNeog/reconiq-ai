"""Launch Reconiq's local FastAPI server from the repository root."""
import argparse
from pathlib import Path
import uvicorn

def main():
    parser = argparse.ArgumentParser(description="Run Reconiq AI locally")
    parser.add_argument("--port", type=int, default=8001,
                        help="Local HTTP port (default: 8001)")
    parser.add_argument("--reload", action="store_true", help="Reload during development")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")
    root = Path(__file__).resolve().parent
    print(f"Reconiq AI dashboard: http://127.0.0.1:{args.port}/", flush=True)
    print(f"Health check: http://127.0.0.1:{args.port}/api/health", flush=True)
    uvicorn.run("backend.main:app", host="127.0.0.1", port=args.port,
                reload=args.reload, reload_dirs=[str(root / "backend")] if args.reload else None)

if __name__ == "__main__":
    main()
