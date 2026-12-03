import { describe, expect, it } from "vitest";

import {
  coerceSectorValue,
  describeSectorData,
  isKnownSectorField,
  readCatalogAttributes,
  readSectorData,
  requiredSectorFields,
  sectorFields,
  unknownSectorKeys,
  validateCatalogAttributes,
  validateSectorData,
  verticalsWithSectorFields,
} from "./sectors";
import type { CatalogAttributes } from "./sectors";

describe("atributos sectoriales por vertical", () => {
  it("cada vertical de servicio define sus propios atributos", () => {
    expect(sectorFields("energy").map((f) => f.key)).toContain("potencia_kw");
    expect(sectorFields("insurance").map((f) => f.key)).toContain("numero_riesgo");
    expect(sectorFields("security").map((f) => f.key)).toContain("tipo_instalacion");
  });

  it("el vertical generico no exige ningun atributo", () => {
    expect(sectorFields("other")).toHaveLength(0);
    expect(requiredSectorFields("other")).toHaveLength(0);
  });

  it("solo los tres verticales de servicio tienen atributos", () => {
    expect(verticalsWithSectorFields().sort()).toEqual(["energy", "insurance", "security"]);
  });

  it("reconoce las claves de un vertical y rechaza las de otro", () => {
    expect(isKnownSectorField("energy", "potencia_kw")).toBe(true);
    expect(isKnownSectorField("energy", "numero_riesgo")).toBe(false);
    expect(isKnownSectorField("insurance", "numero_riesgo")).toBe(true);
  });

  it("lista las claves que no pertenecen al vertical", () => {
    const unknown = unknownSectorKeys("energy", {
      potencia_kw: 4.5,
      numero_riesgo: "X-1",
    });
    expect(unknown).toEqual(["numero_riesgo"]);
  });
});

describe("normalizacion de valores", () => {
  it("convierte a numero y acepta coma decimal", () => {
    const field = sectorFields("energy").find((f) => f.key === "potencia_kw")!;
    expect(coerceSectorValue(field, "4,5")).toBe(4.5);
    expect(coerceSectorValue(field, 4.5)).toBe(4.5);
  });

  it("descarta un numero que no se puede interpretar", () => {
    const field = sectorFields("energy").find((f) => f.key === "potencia_kw")!;
    expect(coerceSectorValue(field, "no es un numero")).toBeUndefined();
  });

  it("interpreta booleanos en sus formas habituales", () => {
    const field = sectorFields("energy").find((f) => f.key === "con_compensacion")!;
    expect(coerceSectorValue(field, "si")).toBe(true);
    expect(coerceSectorValue(field, "no")).toBe(false);
    expect(coerceSectorValue(field, true)).toBe(true);
  });

  it("solo admite las opciones declaradas en un select", () => {
    const field = sectorFields("energy").find((f) => f.key === "tipo_suministro")!;
    expect(coerceSectorValue(field, "electricidad")).toBe("electricidad");
    expect(coerceSectorValue(field, "petroleo")).toBeUndefined();
  });

  it("exige el formato de fecha ISO", () => {
    const field = sectorFields("insurance").find((f) => f.key === "fecha_vencimiento")!;
    expect(coerceSectorValue(field, "2027-03-15")).toBe("2027-03-15");
    expect(coerceSectorValue(field, "15/03/2027")).toBeUndefined();
  });
});

describe("validacion de sector_data", () => {
  it("conserva los atributos validos del vertical", () => {
    const result = validateSectorData("energy", { potencia_kw: "4.5", cups: "ES123" });
    expect(result.data).toEqual({ potencia_kw: 4.5, cups: "ES123" });
    expect(result.discarded).toHaveLength(0);
    expect(result.missing).toHaveLength(0);
  });

  it("descarta las claves que pertenecen a otro vertical", () => {
    const result = validateSectorData("energy", { potencia_kw: 4.5, numero_riesgo: "X-1" });
    expect(result.data).toEqual({ potencia_kw: 4.5 });
    expect(result.discarded).toEqual(["numero_riesgo"]);
  });

  it("avisa de los valores presentes pero ilegibles", () => {
    const result = validateSectorData("energy", { potencia_kw: "mucha" });
    expect(result.data).toEqual({});
    expect(result.invalid).toEqual(["potencia_kw"]);
  });

  it("exige los campos obligatorios cuando es estricto", () => {
    const result = validateSectorData("energy", { cups: "ES123" }, { strict: true });
    expect(result.missing).toEqual(["potencia_kw"]);
  });

  it("no exige los campos obligatorios cuando no es estricto", () => {
    const result = validateSectorData("energy", { cups: "ES123" }, { strict: false });
    expect(result.missing).toHaveLength(0);
  });

  it("trata la ausencia de datos como un objeto vacio", () => {
    const result = validateSectorData("insurance", null);
    expect(result.data).toEqual({});
    expect(result.invalid).toHaveLength(0);
  });
});

describe("descripcion de atributos", () => {
  it("resume los atributos presentes con su etiqueta", () => {
    const text = describeSectorData("insurance", {
      numero_riesgo: "X-99",
      prima_anual: 240,
    });
    expect(text).toContain("Numero de riesgo: X-99");
    expect(text).toContain("Prima anual: 240");
  });

  it("no inventa texto cuando no hay atributos", () => {
    expect(describeSectorData("other", { nada: 1 })).toBe("");
  });
});

describe("lectura de atributos ya guardados", () => {
  it("conserva los primitivos y descarta el resto", () => {
    const data = readSectorData({
      potencia_kw: 4.5,
      cups: "ES123",
      con_compensacion: true,
      anidado: { no: "primitivo" },
      lista: [1, 2],
    });
    expect(data).toEqual({
      potencia_kw: 4.5,
      cups: "ES123",
      con_compensacion: true,
    });
  });

  it("devuelve un objeto vacio si el dato no es un objeto", () => {
    expect(readSectorData(null)).toEqual({});
    expect(readSectorData("texto")).toEqual({});
    expect(readSectorData([1, 2])).toEqual({});
  });
});

describe("atributos del catalogo de ofertas", () => {
  it("acepta un vocabulario libre: no es el del vertical", () => {
    const result = validateCatalogAttributes({
      incluye_instalacion: true,
      cobertura_familiar: "hasta 6 personas",
      anyo_garantia: 3,
    });
    expect(result.discarded).toHaveLength(0);
    expect(result.data).toEqual({
      incluye_instalacion: true,
      cobertura_familiar: "hasta 6 personas",
      anyo_garantia: 3,
    });
  });

  it("descarta valores que no son datos", () => {
    const result = validateCatalogAttributes({
      valido: "si",
      funcion: () => "nope",
      sinDefinir: undefined,
    } as unknown as CatalogAttributes);
    expect(result.data).toEqual({ valido: "si" });
    expect(result.discarded).toEqual(["funcion", "sinDefinir"]);
  });

  it("admite estructuras simples de primitivos", () => {
    const result = validateCatalogAttributes({
      zonas: ["norte", "sur"],
      cobertura: { maximo: 1000, tipo: "todo riesgo" },
    });
    expect(result.data).toEqual({
      zonas: ["norte", "sur"],
      cobertura: { maximo: 1000, tipo: "todo riesgo" },
    });
  });

  it("no guarda una clave vacia", () => {
    const result = validateCatalogAttributes({ "   ": "valor" });
    expect(result.data).toEqual({});
    expect(result.discarded).toEqual(["   "]);
  });

  it("lee del catalogo descartando lo que no es JSON simple", () => {
    const attributes = readCatalogAttributes({
      incluye_instalacion: true,
      anidado: { valor: 1 },
    });
    expect(attributes.incluye_instalacion).toBe(true);
    expect(attributes.anidado).toEqual({ valor: 1 });
  });

  it("acota la profundidad de las estructuras anidadas", () => {
    // Dos niveles de contenedores como maximo; el tercero se descarta entero.
    const result = validateCatalogAttributes({
      nivel1: { nivel2: { nivel3: { nivel4: "demasiado hondo" } } },
    });
    expect(result.data).toEqual({ nivel1: { nivel2: {} } });
  });

  it("admite un primitivo aunque este en el segundo nivel de contenedor", () => {
    const result = validateCatalogAttributes({
      nivel1: { nivel2: { nivel3: "valor" } },
    });
    expect(result.data).toEqual({ nivel1: { nivel2: { nivel3: "valor" } } });
  });

  it("admite un valor primitivo en el segundo nivel", () => {
    const result = validateCatalogAttributes({
      nivel1: { nivel2: "valor" },
    });
    expect(result.data).toEqual({ nivel1: { nivel2: "valor" } });
  });

  it("devuelve un objeto vacio si el catalogo no trae un objeto", () => {
    expect(readCatalogAttributes(null)).toEqual({});
    expect(readCatalogAttributes("texto")).toEqual({});
  });
});
