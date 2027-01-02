// Порядок важен: проверка активации при открытии файла (api) должна выполниться
// до явной `activate()` в extension.test. Новый тест – ещё одна строка импорта.
import './api.test';
import './extension.test';
import './diagnostics.test';

export { run } from './runner';
