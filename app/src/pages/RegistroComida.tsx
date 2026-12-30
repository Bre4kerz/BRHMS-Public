import { useState } from "react";
import { Button } from "../components/Button";
import { endMeal, getCurrentEmployee, getTodayMealBreak, startMeal } from "../lib/data";

export function RegistroComida() {
  const me = getCurrentEmployee();
  const [meal, setMeal] = useState(() => getTodayMealBreak(me.id));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Registro de comida</h1>
      <div className="bg-surface rounded-lg shadow-card p-6 space-y-4">
        {!meal ? (
          <Button onClick={async () => setMeal(await startMeal(me.id))} className="w-full">
            Hora inicio comida
          </Button>
        ) : !meal.horaTermino ? (
          <Button variant="danger" onClick={async () => setMeal(await endMeal(me.id))} className="w-full">
            Hora fin comida
          </Button>
        ) : (
          <p className="text-sm text-success">Comida registrada completa por hoy.</p>
        )}

        <table className="w-full text-sm mt-4">
          <thead>
            <tr className="text-left text-text-muted border-b border-border">
              <th className="py-2 font-medium">Nombre</th>
              <th className="py-2 font-medium">Hora inicio</th>
              <th className="py-2 font-medium">Hora término</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="py-2">{me.nombre}</td>
              <td className="py-2">{meal?.horaInicio ?? "—"}</td>
              <td className="py-2">{meal?.horaTermino ?? "—"}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
