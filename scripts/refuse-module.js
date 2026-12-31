/**
 * A webpack loader that fails the build. A rule uses it for the modules that
 * a bundle must not have; webpack prints which imports lead to the module.
 */
module.exports = function refuseModule() {
  throw new Error(`This bundle must not import ${this.resourcePath}.`);
};
