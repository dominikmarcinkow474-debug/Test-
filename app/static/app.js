
const game = new Chess();

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const moveListEl = document.getElementById("move-list");
const analysisResult = document.getElementById("analysis-result");
const analysisPanel = document.getElementById("analysis-panel");
const bestButton = document.getElementById("best");
const playBestButton = document.getElementById("play-best");

let selected = null;
let legalTargets = [];
let flipped = false;
let suggestedMove = null;

const glyphs = {
  wp: "♙", wn: "♘", wb: "♗", wr: "♖", wq: "♕", wk: "♔",
  bp: "♟", bn: "♞", bb: "♝", br: "♜", bq: "♛", bk: "♚"
};

function filesForBoard() {
  return flipped
    ? ["h","g","f","e","d","c","b","a"]
    : ["a","b","c","d","e","f","g","h"];
}

function ranksForBoard() {
  return flipped
    ? [1,2,3,4,5,6,7,8]
    : [8,7,6,5,4,3,2,1];
}

function render() {
  boardEl.innerHTML = "";

  const files = filesForBoard();
  const ranks = ranksForBoard();

  ranks.forEach((rank, ri) => {
    files.forEach((file, fi) => {
      const square = file + rank;
      const piece = game.get(square);

      const el = document.createElement("button");
      el.type = "button";
      el.className = "square " +
        (((ri + fi) % 2 === 0) ? "light" : "dark");

      if (selected === square) {
        el.classList.add("selected");
      }

      if (legalTargets.includes(square)) {
        el.classList.add(piece ? "capture" : "legal");
      }

      if (piece) {
        const span = document.createElement("span");
        span.className = "piece " +
          (piece.color === "w" ? "white-piece" : "black-piece");

        span.textContent = glyphs[piece.color + piece.type];
        el.appendChild(span);
      }

      el.addEventListener("click", () => onSquare(square));
      boardEl.appendChild(el);
    });
  });

  updateStatus();
  updateMoveList();
}

function onSquare(square) {
  if (game.game_over()) return;

  const piece = game.get(square);

  if (selected && legalTargets.includes(square)) {
    game.move({
      from: selected,
      to: square,
      promotion: "q"
    });

    selected = null;
    legalTargets = [];
    suggestedMove = null;

    render();
    return;
  }

  if (piece && piece.color === game.turn()) {
    selected = square;

    legalTargets = game.moves({
      square,
      verbose: true
    }).map(move => move.to);

  } else {
    selected = null;
    legalTargets = [];
  }

  render();
}

function updateStatus() {
  let message = game.turn() === "w"
    ? "Weiß ist am Zug."
    : "Schwarz ist am Zug.";

  if (game.in_checkmate()) {
    message = "Schachmatt – Spiel beendet.";
  } else if (game.in_draw()) {
    message = "Remis.";
  } else if (game.in_check()) {
    message += " Schach!";
  }

  statusEl.textContent = message;

  document.getElementById("turn-indicator").textContent =
    game.turn() === "w" ? "Weiß am Zug" : "Schwarz am Zug";

  document.getElementById("move-count").textContent =
    "Zug " + (Math.floor(game.history().length / 2) + 1);
}

function updateMoveList() {
  const history = game.history();
  moveListEl.innerHTML = "";

  if (!history.length) {
    const li = document.createElement("li");
    li.textContent = "Das Spiel beginnt.";
    moveListEl.appendChild(li);
    return;
  }

  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement("li");

    li.textContent =
      `${Math.floor(i / 2) + 1}. ${history[i]}` +
      (history[i + 1] ? "   " + history[i + 1] : "");

    moveListEl.appendChild(li);
  }
}

function clearBestMove() {
  suggestedMove = null;
  analysisResult.textContent = "Noch keine Analyse durchgeführt.";
}

function setMode(mode) {
  const training = mode === "training";

  document.querySelectorAll(".mode-button").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.mode === mode
    );
  });

  analysisPanel.hidden = training;
  bestButton.hidden = training;
  playBestButton.hidden = training;

  document.getElementById("mode-description").textContent =
    training
      ? "Spiele selbst und trainiere deine Entscheidungen."
      : "Analysiere Stellungen mit Stockfish als Lernhilfe.";

  clearBestMove();
}

document.querySelectorAll(".mode-button").forEach(button => {
  button.addEventListener("click", () => {
    setMode(button.dataset.mode);
  });
});

document.getElementById("flip").addEventListener("click", () => {
  flipped = !flipped;
  render();
});

document.getElementById("reset").addEventListener("click", () => {
  game.reset();
  selected = null;
  legalTargets = [];
  clearBestMove();
  render();
});

document.getElementById("undo").addEventListener("click", () => {
  game.undo();
  selected = null;
  legalTargets = [];
  clearBestMove();
  render();
});

bestButton.addEventListener("click", async () => {
  bestButton.disabled = true;
  analysisResult.textContent = "Stockfish analysiert …";

  try {
    const response = await fetch("/api/best-move", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        fen: game.fen(),
        depth: 15
      })
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(data.error);
    }

    suggestedMove = data.uci;

    analysisResult.textContent =
      `Bester Zug: ${data.san} | Bewertung: ${data.evaluation.toFixed(2)} | Tiefe: ${data.depth}`;

  } catch (error) {
    analysisResult.textContent =
      error.message || "Analyse nicht verfügbar.";

  } finally {
    bestButton.disabled = false;
  }
});

playBestButton.addEventListener("click", () => {
  if (!suggestedMove) return;

  const move = game.move({
    from: suggestedMove.slice(0, 2),
    to: suggestedMove.slice(2, 4),
    promotion: suggestedMove[4] || "q"
  });

  if (move) {
    selected = null;
    legalTargets = [];
    clearBestMove();
    render();
  }
});

setMode("training");
render();
