
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static("public"));

const partidas = new Map();

const palos = ["espadas", "bastos", "oros", "copas"];

const valores = [
  1, 2, 3, 4, 5, 6, 7, 10, 11, 12
];

function crearMazo() {
  const mazo = [];

  for (const palo of palos) {
    for (const valor of valores) {
      mazo.push({ valor, palo });
    }
  }

  return mazo;
}

function mezclar(mazo) {
  for (let i = mazo.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mazo[i], mazo[j]] = [mazo[j], mazo[i]];
  }

  return mazo;
}

function fuerza(carta) {
  const { valor, palo } = carta;

  if (valor === 1 && palo === "espadas") return 14;
  if (valor === 1 && palo === "bastos") return 13;
  if (valor === 7 && palo === "espadas") return 12;
  if (valor === 7 && palo === "oros") return 11;

  if (valor === 3) return 10;
  if (valor === 2) return 9;
  if (valor === 1) return 8;
  if (valor === 12) return 7;
  if (valor === 11) return 6;
  if (valor === 10) return 5;
  if (valor === 7) return 4;
  if (valor === 6) return 3;
  if (valor === 5) return 2;

  return 1;
}

function crearPartida() {
  const mazo = mezclar(crearMazo());

  const partida = {
    id: crypto.randomUUID(),
    jugador: mazo.splice(0, 3),
    bot: mazo.splice(0, 3),
    cartasJugadas: [],
    puntosJugador: 0,
    puntosBot: 0,
    turno: "jugador",
    estado: "jugando"
  };

  partidas.set(partida.id, partida);

  return partida;
}

function vistaJugador(partida) {
  return {
    id: partida.id,
    cartas: partida.jugador,
    cartasJugadas: partida.cartasJugadas,
    puntosJugador: partida.puntosJugador,
    puntosBot: partida.puntosBot,
    turno: partida.turno,
    estado: partida.estado
  };
}

function jugarCarta(partida, indice) {
  if (partida.estado !== "jugando") {
    return { error: "La partida terminó." };
  }

  if (partida.turno !== "jugador") {
    return { error: "No es tu turno." };
  }

  if (!Number.isInteger(indice) ||
      indice < 0 ||
      indice >= partida.jugador.length) {
    return { error: "Carta inválida." };
  }

  const cartaJugador = partida.jugador.splice(indice, 1)[0];

  const indiceBot = Math.floor(
    Math.random() * partida.bot.length
  );

  const cartaBot = partida.bot.splice(indiceBot, 1)[0];

  partida.cartasJugadas.push({
    jugador: cartaJugador,
    bot: cartaBot
  });

  const fuerzaJugador = fuerza(cartaJugador);
  const fuerzaBot = fuerza(cartaBot);

  let resultado = "empate";

  if (fuerzaJugador > fuerzaBot) {
    partida.puntosJugador++;
    resultado = "jugador";
  } else if (fuerzaBot > fuerzaJugador) {
    partida.puntosBot++;
    resultado = "bot";
  }

  if (partida.puntosJugador >= 2 ||
      partida.puntosBot >= 2 ||
      partida.jugador.length === 0) {
    partida.estado = "terminada";
  }

  partida.turno = "jugador";

  return {
    resultado,
    cartaJugador,
    cartaBot,
    partida: vistaJugador(partida)
  };
}

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

app.post("/api/partida/nueva", (req, res) => {
  const partida = crearPartida();

  res.json(vistaJugador(partida));
});

app.post("/api/partida/:id/jugar", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({
      error: "Partida no encontrada."
    });
  }

  const resultado = jugarCarta(
    partida,
    Number(req.body.indice)
  );

  if (resultado.error) {
    return res.status(400).json(resultado);
  }

  res.json(resultado);
});

io.on("connection", (socket) => {
  console.log("Jugador conectado:", socket.id);

  socket.on("disconnect", () => {
    console.log("Jugador desconectado:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("TRUCOIN funcionando en puerto", PORT);
});
  
