---
name: UniformDistribution
domain: Compute engine
signature: UniformDistribution(real, real) -> expression<UniformDistribution>
summary: Continuous uniform distribution on the interval [a, b].
signatures:
  - call: UniformDistribution(real, real) -> expression<UniformDistribution>
    description: as compute-engine declares it
  - call: UniformDistribution(real, real) -> expression<UniformDistribution>
    description: Continuous uniform distribution on the interval [a, b].
    library: enumeratio-statistics
    type: "(((list<real> | real)?, real?) -> expression<UniformDistribution>) & ((lower: real, upper: real) -> expression<UniformDistribution>)"
    overrides: compute-engine
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: wolfram
    template: UniformDistribution[{$1, $2}]
    arity: 2
    note: Wolfram takes the two bounds as one list.
stub: engine
---
