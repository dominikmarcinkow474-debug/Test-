
from pathlib import Path
import re
import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError
from contextlib import asynccontextmanager

import chess
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.engine import StockfishEngine

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
INDEX_FILE = STATIC_DIR / "index.html"

engine = None


class AnalyzeRequest(BaseModel):
    moves: list[str] = Field(default_factory=list, max_length=500)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global engine
    engine = StockfishEngine()
    engine.start()
    try:
        yield
    finally:
        if engine:
            engine.close()
            engine = None


app = FastAPI(title="Chess Best Move", lifespan=lifespan)

app.mount(
    "/static",
    StaticFiles(directory=str(STATIC_DIR)),
    name="static"
)


def board_from_moves(moves):
    board = chess.Board()

    try:
        for move in moves:
            if not re.fullmatch(r"[a-h][1-8][a-h][1-8][qrbn]?", move):
                raise ValueError("Ungültiges Zugformat")
            board.push_uci(move)
    except (
        ValueError,
        chess.InvalidMoveError,
        chess.IllegalMoveError,
        chess.AmbiguousMoveError
    ):
        raise HTTPException(
            status_code=400,
            detail="Ungültige Schachzüge."
        )

    if board.is_game_over():
        raise HTTPException(
            status_code=400,
            detail="Die Partie ist beendet."
        )

    return board


@app.get("/")
def home():
    return FileResponse(
        str(INDEX_FILE),
        media_type="text/html",
        headers={"Cache-Control": "no-store"}
    )


@app.get("/api/health")
def health():
    return {
        "status": "online",
        "engine": engine is not None and engine.ready
    }


@app.post("/api/analyze")
def analyze(request: AnalyzeRequest):
    if engine is None or not engine.ready:
        raise HTTPException(
            status_code=503,
            detail="Stockfish ist nicht verfügbar."
        )

    board = board_from_moves(request.moves)

    try:
        return engine.analyze(board)
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Engine-Fehler: {str(error)}"
        )


@app.post("/api/popular-move")
def popular_move(request: AnalyzeRequest):
    """
    Zeigt den häufigsten historischen Zug aus dem
    Lichess Opening Explorer für die aktuelle Stellung.
    """
    board = board_from_moves(request.moves)

    params = urlencode({
        "variant": "standard",
        "fen": board.fen(),
        "speeds": "blitz,rapid,classical",
        "ratings": "1600,1800,2000,2200,2500"
    })

    url = f"https://explorer.lichess.ovh/lichess?{params}"

    try:
        req = Request(
            url,
            headers={"User-Agent": "ChessBestMove/1.0"}
        )

        with urlopen(req, timeout=8) as response:
            data = json.loads(response.read().decode("utf-8"))

        moves = data.get("moves", [])

        if not moves:
            return {
                "available": False,
                "message": "Für diese Stellung wurden keine passenden historischen Partiedaten gefunden."
            }

        popular = max(moves, key=lambda item: item.get("total", 0))
        uci = popular.get("uci")

        if not uci:
            raise ValueError("Ungültige Zugdaten.")

        move = chess.Move.from_uci(uci)

        if move not in board.legal_moves:
            raise ValueError("Der Datenbankzug ist in dieser Stellung nicht legal.")

        return {
            "available": True,
            "uci": uci,
            "san": board.san(move),
            "games": popular.get("total", 0),
            "white": popular.get("white", 0),
            "draws": popular.get("draws", 0),
            "black": popular.get("black", 0)
        }

    except (HTTPError, URLError, TimeoutError):
        raise HTTPException(
            status_code=503,
            detail="Die Schachdatenbank ist momentan nicht erreichbar."
        )
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Fehler beim Abrufen der Partiedaten: {str(error)}"
        )
