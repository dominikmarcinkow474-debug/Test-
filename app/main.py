
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import chess
import chess.engine
import os

app = FastAPI(title="Chess Best Move")

STATIC = os.path.join(os.path.dirname(__file__), "static")
app.mount("/static", StaticFiles(directory=STATIC), name="static")

ENGINE_PATH = os.getenv("STOCKFISH_PATH", "/usr/games/stockfish")


class Position(BaseModel):
    fen: str
    depth: int = 15


@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC, "index.html"))


@app.post("/api/best-move")
def best_move(position: Position):
    try:
        board = chess.Board(position.fen)

        if not board.is_valid():
            return {"error": "Ungültige Stellung."}

        with chess.engine.SimpleEngine.popen_uci(ENGINE_PATH) as engine:
            result = engine.analyse(
                board,
                chess.engine.Limit(
                    depth=max(8, min(position.depth, 20))
                )
            )

        pv = result.get("pv", [])

        if not pv:
            return {"error": "Kein legaler Zug verfügbar."}

        move = pv[0]

        return {
            "uci": move.uci(),
            "san": board.san(move),
            "evaluation": result["score"].white().score(
                mate_score=100000
            ) / 100,
            "depth": result.get("depth", position.depth),
            "line": [board.variation_san(pv[:8])]
        }

    except FileNotFoundError:
        return {
            "error": "Stockfish wurde nicht gefunden."
        }

    except Exception as exc:
        return {"error": f"Analyse fehlgeschlagen: {exc}"}
