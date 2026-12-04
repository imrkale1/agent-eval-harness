"""System track: orchestrations that combine several models.

The model track gives every model the same scaffold. The system track lets a
*system* (router + several models + helpers) compete as a single contestant,
scored on the same end-state grader, so cost/latency/reliability can be compared
against any single model. Everything here plugs in through the ModelAdapter
interface, so the orchestrator, grader and runner need no changes.
"""

from .decision import Decision, DecisionNode, EscalateOnErrorNode, FixedNode, OracleNode
from .routed import RoutedAdapter

__all__ = ["Decision", "DecisionNode", "EscalateOnErrorNode", "FixedNode", "OracleNode", "RoutedAdapter"]
