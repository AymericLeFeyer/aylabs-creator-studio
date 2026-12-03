import type { SqliteTodoRepository } from '../../../infrastructure/production/repositories/SqliteTodoRepository.ts';
import {
  matchesSignal,
  type AutoTodoSignal,
} from '../../../domain/production/services/autoTodos.ts';
import type { ManageTodos } from './ManageTodos.ts';

/**
 * Coche d'office les tâches qu'un signal permet de constater (voir `autoTodos.ts`).
 *
 * Passe par `ManageTodos.toggle`, comme un clic : l'étape se coche quand c'était la
 * dernière tâche, la ligne de pile du planning se ferme, une vidéo à l'état d'idée passe en
 * cours. Une tâche déjà cochée n'est pas retouchée (sa date de complétion reste la sienne).
 * Un échec est avalé : une coche de confort ne doit jamais faire échouer l'écriture qui
 * l'a déclenchée.
 */
export class AutoCheckTodos {
  private readonly todos: SqliteTodoRepository;
  private readonly manageTodos: ManageTodos;

  constructor(todos: SqliteTodoRepository, manageTodos: ManageTodos) {
    this.todos = todos;
    this.manageTodos = manageTodos;
  }

  /** Rend les identifiants des tâches cochées par cet appel. */
  apply(productionId: string, signals: readonly AutoTodoSignal[]): string[] {
    if (signals.length === 0) return [];
    try {
      const targets = this.todos
        .listForProduction(productionId)
        .filter((todo) => !todo.checked && signals.some((signal) => matchesSignal(todo, signal)));
      for (const todo of targets) this.manageTodos.toggle(productionId, todo.id, true);
      return targets.map((todo) => todo.id);
    } catch (error) {
      console.warn(`[autoTodos] ${error instanceof Error ? error.message : error}`);
      return [];
    }
  }
}
