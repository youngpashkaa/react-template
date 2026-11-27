/** Splits command-line arguments into `--name value` options, bare `--flag`s and the positional rest. */
export const parseArgs = (argv, { flags = [] } = {}) => {
  const options = {}
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i]
    if (!argument.startsWith('--')) {
      positional.push(argument)
      continue
    }
    const name = argument.slice(2)
    if (flags.includes(name)) options[name] = true
    else options[name] = argv[++i]
  }
  return { options, positional }
}
