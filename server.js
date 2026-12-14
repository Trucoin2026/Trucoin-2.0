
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
        imagen: `https://raw.githubusercontent.com/gjenkins20/spanish-playing-cards-svg/main/card_${NOMBRES[palo]}_${archivo}.svg`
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
        mejor = Math.max(
          mejor,
          20 + valorEnvido(cartas[i]) + valorEnvido(cartas[j])
        );
      }
    }
  }

  return mejor || Math.max(...cartas.map(valorEnvido));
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

function nuevaMano(partida) {
  const mazo = mezclar(crearMazo());

  partida.cartasJugador = mazo.splice(0, 3);
  partida.cartasBot = mazo.splice(0, 3);

  partida.cartasJugadas = [];
  partida.bazas = [];
  partida.turno = "jugador";
  partida.manoTerminada = false;

  partida.trucoNivel = 1;
  partida.trucoPendiente = false;
  partida.puntosTruco = 1;

  partida.florPendiente = false;
  partida.envidoCantado = false;

  const florJugador = tieneFlor(partida.cartasJugador);
  const florBot = tieneFlor(partida.cartasBot);

  if (partida.florHabilitada && florJugador && !florBot) {
    partida.florPendiente = true;
    partida.mensaje = "¡Tenés Flor! Podés cantarla.";
  } else if (partida.florHabilitada && florBot && !florJugador) {
    partida.puntosBot += 3;
    partida.mensaje = "El rival tenía Flor y suma 3 puntos.";
  } else {
    partida.mensaje = "¡Tu turno! Jugá una carta.";
  }
}

function contarBazas(partida) {
  let jugador = 0;
  let bot = 0;

  for (const baza of partida.bazas) {
    if (baza.ganador === "jugador") jugador++;
    if (baza.ganador === "rival") bot++;
  }

  return { jugador, bot };
}

function finalizarMano(partida, ganador) {
  if (partida.manoTerminada) return;

  partida.manoTerminada = true;

  if (ganador === "jugador") {
    partida.puntosJugador += partida.puntosTruco;
    partida.mensaje = `¡Ganaste la mano! Sumás ${partida.puntosTruco} puntos.`;
  } else {
    partida.puntosBot += partida.puntosTruco;
    partida.mensaje = `El rival ganó la mano. Suma ${partida.puntosTruco} puntos.`;
  }

  comprobarFin(partida);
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

function ganadorBaza(jugador, rival) {
  const fJ = fuerza(jugador);
  const fR = fuerza(rival);

  if (fJ > fR) return "jugador";
  if (fR > fJ) return "rival";
  return "parda";
}

function comprobarBazas(partida) {
  const resultado = contarBazas(partida);

  if (resultado.jugador === 2) {
    finalizarMano(partida, "jugador");
    return;
  }

  if (resultado.bot === 2) {
    finalizarMano(partida, "rival");
    return;
  }

  if (partida.bazas.length === 3) {
    if (resultado.jugador > resultado.bot) {
      finalizarMano(partida, "jugador");
    } else if (resultado.bot > resultado.jugador) {
      finalizarMano(partida, "rival");
    } else {
      finalizarMano(partida, "jugador");
    }
    return;
  }

  if (partida.bazas.length === 2) {
    if (resultado.jugador === 1 && resultado.bot === 0) {
      finalizarMano(partida, "jugador");
      return;
    }

    if (resultado.bot === 1 && resultado.jugador === 0) {
      finalizarMano(partida, "rival");
      return;
    }
  }
}

function jugarBot(partida) {
  if (partida.cartasBot.length === 0) return;

  const carta = partida.cartasBot.shift();

  partida.cartasJugadas.push({
    jugador: "rival",
    carta
  });

  if (partida.cartasJugadas.length === 2) {
    const jugadas = partida.cartasJugadas;

    const ganador = ganadorBaza(
      jugadas[0].carta,
      jugadas[1].carta
    );

    partida.bazas.push({
      ganador,
      cartas: jugadas
    });

    partida.cartasJugadas = [];
    comprobarBazas(partida);
  }

  partida.turno = "jugador";

  if (!partida.manoTerminada) {
    partida.mensaje = "Tu turno. Elegí una carta.";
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
    bazas: partida.bazas,
    cartasBotRestantes: partida.cartasBot.length,
    puntosJugador: partida.puntosJugador,
    puntosBot: partida.puntosBot,
    turno: partida.turno,
    trucoNivel: partida.trucoNivel,
    trucoPendiente: partida.trucoPendiente,
    puntosTruco: partida.puntosTruco,
    mensaje: partida.mensaje,
    manoTerminada: partida.manoTerminada
  };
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
    bazas: [],
    turno: "jugador",
    trucoNivel: 1,
    trucoPendiente: false,
    puntosTruco: 1,
    florPendiente: false,
    envidoCantado: false,
    manoTerminada: false,
    mensaje: "Partida iniciada."
  };

  nuevaMano(partida);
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

  if (partida.trucoPendiente) {
    return res.status(400).json({ error: "Primero tenés que responder al Truco." });
  }

  const indice = partida.cartasJugador.findIndex(
    carta => carta.id === req.body.cartaId
  );

  if (indice === -1) {
    return res.status(400).json({ error: "Carta inválida." });
  }

  const carta = partida.cartasJugador.splice(indice, 1)[0];

  partida.cartasJugadas.push({
    jugador: "jugador",
    carta
  });

  if (partida.cartasJugadas.length === 2) {
    const jugadas = partida.cartasJugadas;

    const ganador = ganadorBaza(
      jugadas[0].carta,
      jugadas[1].carta
    );

    partida.bazas.push({
      ganador,
      cartas: jugadas
    });

    partida.cartasJugadas = [];
    comprobarBazas(partida);
  }

  if (!partida.manoTerminada) {
    jugarBot(partida);
  }

  if (partida.manoTerminada) {
    comprobarFin(partida);
  }

  if (!partida.manoTerminada && partida.cartasJugador.length === 0) {
    nuevaMano(partida);
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/truco", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  if (partida.manoTerminada || partida.trucoPendiente) {
    return res.status(400).json({ error: "No se puede cantar Truco ahora." });
  }

  if (partida.trucoNivel >= 4) {
    return res.status(400).json({ error: "Ya se llegó a Vale cuatro." });
  }

  partida.trucoNivel++;

  partida.puntosTruco = partida.trucoNivel;
  partida.mensaje =
    partida.trucoNivel === 2
      ? "¡Truco! El rival acepta."
      : partida.trucoNivel === 3
        ? "¡Retruco! El rival acepta."
        : "¡Vale cuatro! El rival acepta.";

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

  if (!tieneFlor(partida.cartasJugador) || !partida.florPendiente) {
    return res.status(400).json({ error: "No tenés Flor pendiente." });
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

  if (!partida.manoTerminada) {
    nuevaMano(partida);
  }

  res.json(vista(partida));
});

app.post("/api/partida/:id/envido", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida) {
    return res.status(404).json({ error: "Partida no encontrada." });
  }

  if (partida.manoTerminada || partida.envidoCantado) {
    return res.status(400).json({ error: "No se puede cantar Envido ahora." });
  }

  if (
    partida.florPendiente ||
    tieneFlor(partida.cartasJugador) ||
    tieneFlor(partida.cartasBot)
  ) {
    return res.status(400).json({ error: "No se puede cantar Envido si hay Flor." });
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

io.on("connection", socket => {
  console.log("Jugador conectado:", socket.id);
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`TRUCOIN funcionando en el puerto ${PORT}`);
});
  
