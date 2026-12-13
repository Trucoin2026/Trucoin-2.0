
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
const valores = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];

function crearMazo() {
  return palos.flatMap(palo =>
    valores.map(valor => ({ valor, palo }))
  );
}

function mezclar(mazo) {
  for (let i = mazo.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mazo[i], mazo[j]] = [mazo[j], mazo[i]];
  }
  return mazo;
}

function fuerza(c) {
  if (c.valor === 1 && c.palo === "espadas") return 14;
  if (c.valor === 1 && c.palo === "bastos") return 13;
  if (c.valor === 7 && c.palo === "espadas") return 12;
  if (c.valor === 7 && c.palo === "oros") return 11;
  if (c.valor === 3) return 10;
  if (c.valor === 2) return 9;
  if (c.valor === 1) return 8;
  if (c.valor === 12) return 7;
  if (c.valor === 11) return 6;
  if (c.valor === 10) return 5;
  if (c.valor === 7) return 4;
  if (c.valor === 6) return 3;
  if (c.valor === 5) return 2;
  return 1;
}

function calcularEnvido(cartas) {
  let mejor = 0;

  for (let i = 0; i < cartas.length; i++) {
    for (let j = i + 1; j < cartas.length; j++) {
      if (cartas[i].palo === cartas[j].palo) {
        const a = cartas[i].valor >= 10 ? 0 : cartas[i].valor;
        const b = cartas[j].valor >= 10 ? 0 : cartas[j].valor;
        mejor = Math.max(mejor, 20 + a + b);
      }
    }
  }

  for (const c of cartas) {
    mejor = Math.max(
      mejor,
      c.valor >= 10 ? 0 : c.valor
    );
  }

  return mejor;
}

function vista(partida) {
  return {
    id: partida.id,
    cartas: partida.jugador,
    cartasJugadas: partida.cartasJugadas,
    puntosJugador: partida.puntosJugador,
    puntosBot: partida.puntosBot,
    bazasJugador: partida.bazasJugador,
    bazasBot: partida.bazasBot,
    turno: partida.turno,
    estado: partida.estado,
    apuesta: partida.apuesta,
    mensaje: partida.mensaje
  };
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
    bazasJugador: 0,
    bazasBot: 0,
    turno: "jugador",
    estado: "jugando",
    apuesta: null,
    mensaje: "¡Comienza la partida!",
    nivelTruco: 1
  };

  partidas.set(partida.id, partida);
  return partida;
}

function comprobarFinal(partida) {
  if (partida.puntosJugador >= 15) {
    partida.estado = "terminada";
    partida.mensaje = "¡Ganaste la partida!";
  }

  if (partida.puntosBot >= 15) {
    partida.estado = "terminada";
    partida.mensaje = "El bot ganó la partida.";
  }
}

function repartirNuevaMano(partida) {
  const mazo = mezclar(crearMazo());

  partida.jugador = mazo.splice(0, 3);
  partida.bot = mazo.splice(0, 3);
  partida.cartasJugadas = [];
  partida.bazasJugador = 0;
  partida.bazasBot = 0;
  partida.turno = "jugador";
  partida.apuesta = null;
  partida.nivelTruco = 1;
  partida.estado = "jugando";
}

function resolverMano(partida) {
  let puntos = partida.nivelTruco;

  if (partida.bazasJugador > partida.bazasBot) {
    partida.puntosJugador += puntos;
    partida.mensaje = "Ganaste la mano: +" + puntos + " puntos.";
  } else if (partida.bazasBot > partida.bazasJugador) {
    partida.puntosBot += puntos;
    partida.mensaje = "El bot ganó la mano: +" + puntos + " puntos.";
  } else {
    partida.puntosJugador += puntos;
    partida.mensaje = "Mano empatada. Punto para el jugador.";
  }

  comprobarFinal(partida);

  if (partida.estado !== "terminada") {
    repartirNuevaMano(partida);
  }
}

function jugarCarta(partida, indice) {
  if (partida.estado !== "jugando") {
    return { error: "La partida terminó." };
  }

  if (partida.apuesta) {
    return { error: "Primero debes responder la apuesta." };
  }

  if (!Number.isInteger(indice) ||
      indice < 0 ||
      indice >= partida.jugador.length) {
    return { error: "Carta inválida." };
  }

  const cartaJugador = partida.jugador.splice(indice, 1)[0];

  const indiceBot = Math.floor(Math.random() * partida.bot.length);
  const cartaBot = partida.bot.splice(indiceBot, 1)[0];

  const fuerzaJugador = fuerza(cartaJugador);
  const fuerzaBot = fuerza(cartaBot);

  let resultado = "empate";

  if (fuerzaJugador > fuerzaBot) {
    partida.bazasJugador++;
    resultado = "jugador";
  } else if (fuerzaBot > fuerzaJugador) {
    partida.bazasBot++;
    resultado = "bot";
  }

  partida.cartasJugadas.push({
    jugador: cartaJugador,
    bot: cartaBot,
    resultado
  });

  partida.mensaje =
    resultado === "jugador" ? "Ganaste esta baza." :
    resultado === "bot" ? "El bot ganó esta baza." :
    "La baza terminó empatada.";

  if (
    partida.bazasJugador >= 2 ||
    partida.bazasBot >= 2 ||
    partida.jugador.length === 0
  ) {
    resolverMano(partida);
  }

  return {
    resultado,
    partida: vista(partida)
  };
}

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

app.post("/api/partida/nueva", (req, res) => {
  const partida = crearPartida();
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

  const resultado = jugarCarta(partida, Number(req.body.indice));

  if (resultado.error) {
    return res.status(400).json(resultado);
  }

  res.json(resultado);
});

app.post("/api/partida/:id/envido", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida || partida.estado !== "jugando") {
    return res.status(400).json({ error: "Partida no disponible." });
  }

  if (partida.cartasJugadas.length > 0 || partida.apuesta) {
    return res.status(400).json({ error: "No se puede cantar envido ahora." });
  }

  const tipo = req.body.tipo;
  const valores = {
    envido: 2,
    real: 3,
    falta: Math.max(1, 15 - Math.min(partida.puntosJugador, partida.puntosBot))
  };

  if (!valores[tipo]) {
    return res.status(400).json({ error: "Canto inválido." });
  }

  const puntosJugador = calcularEnvido(partida.jugador);
  const puntosBot = calcularEnvido(partida.bot);

  const botQuiere = Math.random() < 0.75;

  if (!botQuiere) {
    partida.puntosJugador += tipo === "envido" ? 1 : 1;
    partida.mensaje = "El bot no quiso el envido. Ganaste 1 punto.";
  } else {
    const ganaJugador = puntosJugador >= puntosBot;
    const puntos = valores[tipo];

    if (ganaJugador) {
      partida.puntosJugador += puntos;
      partida.mensaje =
        "Ganaste el envido: " + puntosJugador + " contra " + puntosBot + ".";
    } else {
      partida.puntosBot += puntos;
      partida.mensaje =
        "El bot ganó el envido: " + puntosBot + " contra " + puntosJugador + ".";
    }
  }

  comprobarFinal(partida);
  res.json(vista(partida));
});

app.post("/api/partida/:id/truco", (req, res) => {
  const partida = partidas.get(req.params.id);

  if (!partida || partida.estado !== "jugando" || partida.apuesta) {
    return res.status(400).json({ error: "No se puede cantar truco ahora." });
  }

  const tipo = req.body.tipo;
  const niveles = {
    truco: 2,
    retruco: 3,
    vale4: 4
  };

  if (!niveles[tipo] || niveles[tipo] <= partida.nivelTruco) {
    return res.status(400).json({ error: "Canto inválido." });
  }

  partida.nivelTruco = niveles[tipo];
  partida.mensaje = "El bot aceptó el " + tipo + ".";
  res.json(vista(partida));
});

io.on("connection", socket => {
  console.log("Jugador conectado:", socket.id);

  socket.on("disconnect", () => {
    console.log("Jugador desconectado:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("TRUCOIN funcionando en puerto", PORT);
});
         
