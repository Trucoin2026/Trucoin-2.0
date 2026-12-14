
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

const PALOS = ["espadas", "bastos", "oros", "copas"];

const NOMBRES = {
  espadas: "swords",
  bastos: "clubs",
  oros: "coins",
  copas: "cups"
};

function crearMazo() {
  const mazo = [];

  for (const palo of PALOS) {
    for (const numero of [1, 2, 3, 4, 5, 6, 7, 10, 11, 12]) {
      const archivo = String(numero).padStart(2, "0");

      mazo.push({
        id: `${palo}-${numero}`,
        palo,
        numero,
        imagen:
          `https://raw.githubusercontent.com/gjenkins20/spanish-playing-cards-svg/main/card_${NOMBRES[palo]}_${archivo}.svg`
      });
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
  const n = carta.numero;
  const p = carta.palo;

  if (n === 1 && p === "espadas") return 14;
  if (n === 1 && p === "bastos") return 13;
  if (n === 7 && p === "espadas") return 12;
  if (n === 7 && p === "oros") return 11;
  if (n === 3) return 10;
  if (n === 2) return 9;
  if (n === 1) return 8;
  if (n === 12) return 7;
  if (n === 11) return 6;
  if (n === 10) return 5;
  if (n === 7) return 4;
  if (n === 6) return 3;
  if (n === 5) return 2;
  return 1;
}

function valorEnvido(carta) {
  return carta.numero >= 10 ? 0 : carta.numero;
}

function calcularEnvido(cartas) {
  let mejor = 0;

  for (let i = 0; i < cartas.length; i++) {
    for (let j = i + 1; j < cartas.length; j++) {
      if (cartas[i].palo === cartas[j].palo) {
        const total =
          20 +
          valorEnvido(cartas[i]) +
          valorEnvido(cartas[j]);

        mejor = Math.max(mejor, total);
      }
    }
  }

  if (mejor === 0) {
    mejor = Math.max(...cartas.map(valorEnvido));
  }

  return mejor;
}

function tieneFlor(cartas) {
  return cartas.length === 3 &&
    cartas.every(c => c.palo === cartas[0].palo);
}

function calcularFlor(cartas) {
  if (!tieneFlor(cartas)) return 0;

  return 20 + cartas.reduce(
    (total, carta) => total + valorEnvido(carta),
    0
  );
}

function repartir(partida) {
  const mazo = mezclar(crearMazo());

  partida.cartasJugador = mazo.splice(0, 3);
  partida.cartasBot = mazo.splice(0, 3);
  partida.cartasJugadas = [];

  partida.turno = "jugador";
  partida.manoTerminada = false;
  partida.florPendiente = false;
  partida.envidoCantado = false;
  partida.trucoCantado = false;

  const florJugador = tieneFlor(partida.cartasJugador);
  const florBot = tieneFlor(partida.cartasBot);

  if (partida.florHabilitada && florBot && !florJugador) {
    partida.puntosBot += 3;
    partida.mensaje = "El rival tenía Flor y suma 3 puntos.";
  } else if (partida.florHabilitada && florJugador) {
    partida.florPendiente = true;
    partida.mensaje = "¡Tenés Flor! Podés cantarla.";
  } else {
    partida.mensaje = "¡Tu turno! Jugá una carta.";
  }
}

function vista(partida) {
  return {
    id: partida.id,
    objetivo: partida.objetivo,
    florHabilitada: partida.florHabilitada,
    florPendiente: partida.florPendiente,
    tieneFlor: tieneFlor(partida.cartasJugador),
    cartas: partida.cartasJugador,
    cartasJugadas: partida.cartasJugadas,
    cartasBotRestantes: partida.cartasBot.length,
    puntosJugador: partida.puntosJugador,
    puntosBot: partida.puntosBot,
    turno: partida.turno,
    mensaje: partida.mensaje,
    manoTerminada: partida.manoTerminada
  };
}

function comprobarFin(partida) {
  if (partida.puntosJugador >= partida.objetivo) {
    partida.mensaje = "¡Ganaste la partida!";
    partida.manoTerminada = true;
  }

  if (partida.puntosBot >= partida.objetivo) {
    partida.mensaje = "El rival ganó la partida.";
    partida.manoTerminada = true;
  }
}

function jugarBot(partida) {
  if (partida.cartasBot.length === 0) return;

  const indice = Math.floor(
    Math.random() * partida.cartasBot.length
  );

  const carta = partida.cartasBot.splice(indice, 1)[0];

  partida.cartasJugadas.push({
    jugador: "rival",
    carta
  });

  partida.turno = "jugador";
  partida.mensaje = "Tu turno. Elegí una carta.";
}

app.get("/api/salud", (req, res) => {
  res.json({ funcionando: true });
});

app.post("/api/partida/nueva", (req, res) => {
  const objetivo = Number(req.body.objetivo) === 30 ? 30 : 15;

  const partida = {
    id: crypto.randomUUID(),
    objetivo,
    florHabilitada: objetivo === 30,
    puntosJugador: 0,
    puntosBot: 0,
    cartasJugador: [],
    cartasBot: [],
    cartasJugadas: [],
    turno: "jugador",
    florPendiente: false,
    manoTerminada: false,
    mensaje: "Partida iniciada."
  };

  repartir(partida);
  partidas.set(partida.id, partida);

  res.json(vista(partida));
});

app.get("/api/partida/:id", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/jugar", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  if (partida.manoTerminada || partida.turno !== "jugador") {
    return res.status(400).json({ error: "No es tu turno." });
  }

  const indice = partida.cartasJugador.findIndex(
    carta => carta.id === req.body.cartaId
  );

  if (indice === -1) {
    return res.status(400).json({ error: "Carta inválida." });
  }

  const cartaJugador = partida.cartasJugador.splice(indice, 1)[0];

  partida.cartasJugadas.push({
    jugador: "jugador",
    carta: cartaJugador
  });

  jugarBot(partida);

  if (partida.cartasJugador.length === 0) {
    const jugadas = partida.cartasJugadas.slice(-2);

    if (jugadas.length === 2) {
      const jugadorGana =
        fuerza(jugadas[0].carta) >= fuerza(jugadas[1].carta);

      if (jugadorGana) {
        partida.puntosJugador += 1;
      } else {
        partida.puntosBot += 1;
      }
    }

    comprobarFin(partida);

    if (!partida.manoTerminada) {
      repartir(partida);
    }
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/flor", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  if (!partida.florHabilitada) {
    return res.status(400).json({ error: "Flor solo está habilitada a 30 puntos." });
  }

  if (!tieneFlor(partida.cartasJugador)) {
    return res.status(400).json({ error: "No tenés Flor." });
  }

  if (!partida.florPendiente) {
    return res.status(400).json({ error: "No hay Flor pendiente." });
  }

  const florJugador = calcularFlor(partida.cartasJugador);
  const florBot = calcularFlor(partida.cartasBot);

  if (florJugador >= florBot) {
    partida.puntosJugador += 3;
    partida.mensaje = "¡Tu Flor gana! Sumás 3 puntos.";
  } else {
    partida.puntosBot += 3;
    partida.mensaje = "La Flor del rival gana.";
  }

  partida.florPendiente = false;
  comprobarFin(partida);

  if (!partida.manoTerminada) repartir(partida);

  res.json(vista(partida));
});

app.post("/api/partida/:id/envido", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  if (partida.florPendiente ||
      tieneFlor(partida.cartasJugador) ||
      tieneFlor(partida.cartasBot)) {
    return res.status(400).json({ error: "No se puede cantar Envido si hay Flor." });
  }

  if (partida.envidoCantado) {
    return res.status(400).json({ error: "El Envido ya fue cantado." });
  }

  partida.envidoCantado = true;

  const jugador = calcularEnvido(partida.cartasJugador);
  const bot = calcularEnvido(partida.cartasBot);

  if (jugador >= bot) {
    partida.puntosJugador += 2;
    partida.mensaje = "Ganaste el Envido. Sumás 2 puntos.";
  } else {
    partida.puntosBot += 2;
    partida.mensaje = "El rival ganó el Envido.";
  }

  comprobarFin(partida);
  res.json(vista(partida));
});

app.post("/api/partida/:id/truco", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  partida.trucoCantado = true;
  partida.mensaje = "¡Truco! En esta versión de prueba el rival acepta.";

  res.json(vista(partida));
});

io.on("connection", socket => {
  console.log("Jugador conectado:", socket.id);
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`TRUCOIN funcionando en el puerto ${PORT}`);
});
      
