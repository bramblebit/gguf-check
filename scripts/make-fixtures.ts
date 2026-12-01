import { writeFixtures, FIXTURE_DIR } from '../tests/helpers/fixtures';

const names = writeFixtures();
console.log(
  `${names.length} Fixtures geschrieben nach ${FIXTURE_DIR}:\n  ${names.join('\n  ')}`,
);
